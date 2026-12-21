import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { SETTINGS_SECTION_LABELS } from '../../constants/labels';
import { getFileStore } from '../../data/file-store';
import type { FileStore } from '../../data/file-store';
import { formatSize } from '../work/format-size';
import { Button, ProgressBar } from '../../ui';
import styles from './settings-page.module.css';

export interface StorageInfo {
  usedBytes: number;
  quotaBytes: number | null;
  persisted: boolean | null;
  canRequest: boolean;
}

/**
 * Reads the storage estimate plus the persistence state. `storage` is optional: without a
 * `StorageManager` (Tier 2 browsers, tests) only the usage is reported.
 */
export async function readStorageInfo(
  store: FileStore,
  storage?: StorageManager,
): Promise<StorageInfo> {
  const usage = await store.usage();
  let persisted: boolean | null = null;
  if (storage && typeof storage.persisted === 'function') {
    persisted = await storage.persisted();
  }
  const canRequest =
    Boolean(storage && typeof storage.persist === 'function') && persisted === false;

  return { usedBytes: usage.usedBytes, quotaBytes: usage.quotaBytes, persisted, canRequest };
}

export interface StorageSectionProps {
  /** Defaults to the app-wide `FileStore`; tests inject a double. */
  store?: FileStore;
  /** Defaults to `navigator.storage`; tests inject a `StorageManager` double. */
  storage?: StorageManager;
}

export function StorageSection({
  store = getFileStore(),
  storage = navigator.storage,
}: StorageSectionProps = {}): ReactElement {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [persistRefused, setPersistRefused] = useState(false);

  useEffect(() => {
    let active = true;

    function refresh(): void {
      void readStorageInfo(store, storage)
        .then((next) => {
          if (active) setInfo(next);
        })
        .catch(() => {
          // Leave the label without a number when the browser cannot estimate; the next
          // visibility change retries.
        });
    }

    function handleVisibilityChange(): void {
      if (document.visibilityState === 'visible') refresh();
    }

    refresh();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [store, storage]);

  const quotaBytes = info?.quotaBytes ?? null;
  const hasQuota = quotaBytes !== null && quotaBytes > 0;
  const usageValue =
    info === null
      ? null
      : hasQuota && quotaBytes !== null
        ? SETTINGS_SECTION_LABELS.usageOf(formatSize(info.usedBytes), formatSize(quotaBytes))
        : formatSize(info.usedBytes);
  const usageRatio =
    info !== null && hasQuota && quotaBytes !== null ? info.usedBytes / quotaBytes : 0;

  function handlePersist(): void {
    if (!storage || typeof storage.persist !== 'function') return;

    void storage
      .persist()
      .then(async (granted) => {
        setPersistRefused(!granted);
        setInfo(await readStorageInfo(store, storage));
      })
      .catch((error: unknown) => console.error('Could not persist storage', error));
  }

  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>{SETTINGS_SECTION_LABELS.storage}</h2>

      <div className={styles.usage}>
        <span className={styles.usageLabel}>{SETTINGS_SECTION_LABELS.storageUsed}</span>
        {usageValue !== null ? <span className={styles.usageValue}>{usageValue}</span> : null}
        {hasQuota ? (
          <ProgressBar value={usageRatio} label={SETTINGS_SECTION_LABELS.usageBar} />
        ) : null}
      </div>

      {info !== null && info.persisted !== null ? (
        <div className={styles.persistence}>
          <p className={styles.persistenceText}>
            {info.persisted
              ? SETTINGS_SECTION_LABELS.persisted
              : SETTINGS_SECTION_LABELS.notPersisted}
          </p>
          {!info.persisted && info.canRequest ? (
            <Button size="sm" onClick={handlePersist}>
              {SETTINGS_SECTION_LABELS.persist}
            </Button>
          ) : null}
          {persistRefused ? (
            <p className={styles.hint}>{SETTINGS_SECTION_LABELS.persistRefused}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

import { useEffect, useRef, useState } from 'react';
import type { ReactElement, Ref } from 'react';
import { Link } from 'react-router';
import { ROUTES } from '../../app/routes';
import { FEEDBACK_LABELS, SETTINGS_LABELS, SETTINGS_SECTION_LABELS } from '../../constants/labels';
import { getFileStore } from '../../data/file-store';
import type { FileStore } from '../../data/file-store';
import { Button, ProgressBar, useToast } from '../../ui';
import { formatSize } from '../work/format-size';
import { quotaErrorDescription, SETTINGS_TOAST_KEYS } from './settings-feedback';
import styles from './settings-page.module.css';

export const STORAGE_SECTION_ID = 'armazenamento';

const PROTECT_TITLE_ID = 'settings-protect-title';
const PROTECT_HINT_ID = 'settings-protect-hint';
const PROTECT_REFUSED_ID = 'settings-protect-refused';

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
    try {
      persisted = await storage.persisted();
    } catch {
      // A browser that exposes `persisted()` but rejects it: show only the usage.
      persisted = null;
    }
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
  /** Focus target when `/configuracoes#armazenamento` is opened. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** Called once when the first storage read settles (success or failure). */
  onReady?: () => void;
}

export function StorageSection({
  store = getFileStore(),
  storage = navigator.storage,
  titleRef,
  onReady,
}: StorageSectionProps = {}): ReactElement {
  const toast = useToast();
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [persistRefused, setPersistRefused] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const requestingRef = useRef(false);
  const mountedRef = useRef(true);
  const onReadyRef = useRef(onReady);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    let settled = false;

    function markReady(): void {
      if (settled) return;
      settled = true;
      onReadyRef.current?.();
    }

    function refresh(): void {
      void readStorageInfo(store, storage)
        .then((next) => {
          if (!active) return;
          setInfo(next);
          // Granted elsewhere (e.g. after installing the app): the refusal hint no longer applies.
          if (next.persisted === true) setPersistRefused(false);
          markReady();
        })
        .catch(() => {
          // Leave the label without a number when the browser cannot estimate; the next
          // visibility change retries.
          if (active) markReady();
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
  const usageRatio =
    info !== null && hasQuota && quotaBytes !== null ? info.usedBytes / quotaBytes : 0;
  const persisted = info?.persisted ?? null;
  const protectHint = persisted
    ? SETTINGS_SECTION_LABELS.persisted
    : info?.canRequest
      ? SETTINGS_LABELS.protectFilesHint
      : SETTINGS_SECTION_LABELS.notPersisted;

  function runPersistRequest(): void {
    if (requestingRef.current || !storage || typeof storage.persist !== 'function') return;

    requestingRef.current = true;
    if (mountedRef.current) setRequesting(true);

    void storage
      .persist()
      .then(async (granted) => {
        toast.dismiss(SETTINGS_TOAST_KEYS.persistStorage);
        if (!mountedRef.current) return;
        try {
          const next = await readStorageInfo(store, storage);
          if (!mountedRef.current) return;
          setPersistRefused(!granted && next.persisted !== true);
          setInfo(next);
        } catch {
          if (!mountedRef.current) return;
          setPersistRefused(!granted);
          if (granted) {
            setInfo((prev) => (prev ? { ...prev, persisted: true, canRequest: false } : prev));
          }
        }
      })
      .catch((error: unknown) => {
        toast.show({
          key: SETTINGS_TOAST_KEYS.persistStorage,
          tone: 'error',
          message: FEEDBACK_LABELS.persistFailed,
          description: quotaErrorDescription(error),
          action: {
            label: FEEDBACK_LABELS.retry,
            onClick: () => {
              runPersistRequest();
            },
          },
        });
      })
      .finally(() => {
        requestingRef.current = false;
        if (mountedRef.current) setRequesting(false);
      });
  }

  return (
    <section
      id={STORAGE_SECTION_ID}
      className={`${styles.section} ${styles.storageSection}`}
      aria-labelledby="settings-storage-heading"
    >
      <h2
        id="settings-storage-heading"
        ref={titleRef}
        tabIndex={-1}
        className={styles.sectionTitle}
      >
        {SETTINGS_SECTION_LABELS.storage}
      </h2>

      <div className={styles.card}>
        <div className={styles.usageBlock}>
          {info === null ? (
            <span className={styles.usageLabel}>{SETTINGS_SECTION_LABELS.storageUsed}</span>
          ) : (
            <div className={styles.usageLine}>
              <span className={styles.usageValue}>
                {SETTINGS_LABELS.used(formatSize(info.usedBytes))}
              </span>
              {hasQuota && quotaBytes !== null ? (
                <span className={styles.usageQuota}>
                  {SETTINGS_LABELS.ofQuota(formatSize(quotaBytes))}
                </span>
              ) : null}
            </div>
          )}
          {hasQuota ? (
            <ProgressBar value={usageRatio} label={SETTINGS_SECTION_LABELS.usageBar} />
          ) : null}
        </div>

        {persisted !== null ? (
          <div className={styles.row}>
            <div className={styles.rowText}>
              <span id={PROTECT_TITLE_ID} className={styles.rowTitle}>
                {SETTINGS_LABELS.protectFiles}
              </span>
              <span id={PROTECT_HINT_ID} className={styles.hint}>
                {protectHint}
              </span>
              {persisted === false && persistRefused ? (
                <span id={PROTECT_REFUSED_ID} className={styles.hint}>
                  {SETTINGS_SECTION_LABELS.persistRefused}
                </span>
              ) : null}
            </div>
            {persisted === false && info?.canRequest ? (
              <Button
                variant="secondary"
                onClick={runPersistRequest}
                busy={requesting}
                className={styles.protectButton}
                aria-labelledby={PROTECT_TITLE_ID}
                aria-describedby={
                  persistRefused ? `${PROTECT_HINT_ID} ${PROTECT_REFUSED_ID}` : PROTECT_HINT_ID
                }
              >
                {SETTINGS_LABELS.protect}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <p className={styles.freeSpace}>
        {SETTINGS_LABELS.freeSpaceBefore}
        <Link to={ROUTES.library} className={styles.freeSpaceLink}>
          {SETTINGS_LABELS.freeSpaceLink}
        </Link>
        {SETTINGS_LABELS.freeSpaceAfter}
      </p>
    </section>
  );
}

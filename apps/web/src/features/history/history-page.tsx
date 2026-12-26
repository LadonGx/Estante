import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes';
import {
  ACTIVITY_LABELS,
  HISTORY_LABELS,
  LOADING_LABELS,
  NAV_LABELS,
} from '../../constants/labels';
import { ACTIVITY_LIMIT, useHistorySnapshot } from '../../data/repos';
import {
  Button,
  EmptyState,
  IconHistory,
  SkeletonScreen,
  useDelayedLoading,
  useToast,
} from '../../ui';
import { ActivityList } from '../activity/activity-list';
import { ActivitySkeleton } from '../activity/activity-skeleton';
import { useNow } from '../activity/use-now';
import { buildHistoryEntries, type HistoryEntry } from './history-entries';
import { hideFromHistoryWithFeedback, type HistoryHideHooks } from './history-feedback';
import { HistoryRow, historyRowIso } from './history-row';
import styles from '../activity/activity-list.module.css';

function entryKey(entry: HistoryEntry): string {
  return entry.work.id;
}

interface PendingFocus {
  removedWorkId: string;
  /** Position of the removed row in the list before it disappeared. */
  index: number;
}

/**
 * `/historico` (spec 10): works read recently, newest read first, grouped by local day.
 * The only write is `workRepo.hideFromHistory`; the feature never touches `Progress`.
 */
export function HistoryPage(): ReactElement {
  const snapshot = useHistorySnapshot();
  const now = useNow();
  const navigate = useNavigate();
  const toast = useToast();

  const headingRef = useRef<HTMLHeadingElement>(null);
  const linkRefsRef = useRef(new Map<string, HTMLAnchorElement>());
  const pendingFocusRef = useRef<PendingFocus | null>(null);
  const removingRef = useRef(new Set<string>());
  const entriesRef = useRef<HistoryEntry[] | null>(null);

  const entries = useMemo(() => (snapshot ? buildHistoryEntries(snapshot) : null), [snapshot]);
  const isLoading = snapshot === undefined || entries === null;
  const showSkeleton = useDelayedLoading(isLoading);

  const registerLink = useCallback((workId: string, node: HTMLAnchorElement | null): void => {
    if (node === null) {
      linkRefsRef.current.delete(workId);
    } else {
      linkRefsRef.current.set(workId, node);
    }
  }, []);

  // The live query drops a hidden row asynchronously. Once it is gone, move focus to the row
  // that took its place (next, else previous), or to the heading when the list became empty.
  useLayoutEffect(() => {
    if (entries === null) return;
    entriesRef.current = entries;
    // A removal stays guarded until its row is really gone, so a fast second click on the same
    // button cannot hide the work twice or show the toast twice.
    for (const workId of removingRef.current) {
      if (!entries.some((entry) => entry.work.id === workId)) removingRef.current.delete(workId);
    }

    const pending = pendingFocusRef.current;
    if (pending === null) return;
    if (entries.some((entry) => entry.work.id === pending.removedWorkId)) return;
    pendingFocusRef.current = null;

    const next = entries[pending.index] ?? entries[pending.index - 1];
    if (next === undefined) {
      headingRef.current?.focus();
    } else {
      linkRefsRef.current.get(next.work.id)?.focus();
    }
  }, [entries]);

  const handleRemove = useCallback(
    (entry: HistoryEntry): void => {
      const workId = entry.work.id;
      if (removingRef.current.has(workId) || entriesRef.current === null) return;
      const index = entriesRef.current.findIndex((item) => item.work.id === workId);
      if (index < 0) return;

      const hooks: HistoryHideHooks = {
        onStart: () => {
          const list = entriesRef.current;
          const currentIndex = list?.findIndex((item) => item.work.id === workId) ?? -1;
          pendingFocusRef.current =
            currentIndex >= 0 ? { removedWorkId: workId, index: currentIndex } : null;
          removingRef.current.add(workId);
        },
        onFailure: () => {
          removingRef.current.delete(workId);
          if (pendingFocusRef.current?.removedWorkId === workId) pendingFocusRef.current = null;
        },
        onUndoSuccess: () => {
          removingRef.current.delete(workId);
          if (pendingFocusRef.current?.removedWorkId === workId) pendingFocusRef.current = null;
        },
      };

      hideFromHistoryWithFeedback(workId, toast, hooks);
    },
    [toast],
  );

  if (isLoading || showSkeleton) {
    if (showSkeleton) {
      return (
        <SkeletonScreen label={LOADING_LABELS.history} className={styles.page}>
          <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
            {NAV_LABELS.history}
          </h1>
          <ActivitySkeleton />
        </SkeletonScreen>
      );
    }

    return (
      <section className={styles.page} aria-busy="true">
        <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
          {NAV_LABELS.history}
        </h1>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
        {NAV_LABELS.history}
      </h1>

      {entries.length === 0 ? (
        <div className={styles.emptyWrapper}>
          <EmptyState
            icon={<IconHistory size={28} />}
            title={HISTORY_LABELS.empty}
            action={
              <Button variant="primary" onClick={() => void navigate(ROUTES.library)}>
                {HISTORY_LABELS.goToLibrary}
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <ActivityList
            items={entries}
            getKey={entryKey}
            getIso={historyRowIso}
            now={now}
            renderItem={(entry) => (
              <HistoryRow
                entry={entry}
                now={now}
                onRemove={handleRemove}
                registerLink={registerLink}
              />
            )}
          />

          {snapshot.works.length === ACTIVITY_LIMIT ? (
            <p className={styles.capNote}>{ACTIVITY_LABELS.capNote(ACTIVITY_LIMIT)}</p>
          ) : null}
        </>
      )}
    </section>
  );
}

import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { useNavigate } from 'react-router';
import type { Work, WorkFile } from '@estante/shared';
import { ROUTES } from '../../app/routes';
import { ACTIVITY_LABELS, LOADING_LABELS, NAV_LABELS, NEW_LABELS } from '../../constants/labels';
import { ACTIVITY_LIMIT, useNewFilesSnapshot } from '../../data/repos';
import { Button, EmptyState, IconSparkle, SkeletonScreen, useDelayedLoading } from '../../ui';
import { ActivityList } from '../activity/activity-list';
import { ActivitySkeleton } from '../activity/activity-skeleton';
import { useNow } from '../activity/use-now';
import { buildNewEntries, type NewEntry } from './new-entries';
import { NewRow } from './new-row';
import styles from '../activity/activity-list.module.css';

function entryKey(entry: NewEntry): string {
  return entry.file.id;
}

function entryIso(entry: NewEntry): string {
  return entry.file.importedAt;
}

/**
 * A file label is redundant only when the work has exactly one file in the snapshot and that
 * file's label is the work title itself.
 */
function shouldShowFileLabel(
  file: WorkFile,
  work: Work,
  fileCountByWorkId: ReadonlyMap<string, number>,
): boolean {
  return !(fileCountByWorkId.get(work.id) === 1 && file.label === work.title);
}

/** `/novos` (spec 10): recently imported files, newest import first, grouped by local day. */
export function NewPage(): ReactElement {
  const snapshot = useNewFilesSnapshot();
  const now = useNow();
  const navigate = useNavigate();

  const entries = useMemo(() => (snapshot ? buildNewEntries(snapshot) : null), [snapshot]);
  const isLoading = snapshot === undefined || entries === null;
  const showSkeleton = useDelayedLoading(isLoading);

  const fileCountByWorkId = useMemo(() => {
    const counts = new Map<string, number>();
    if (!snapshot) return counts;
    for (const file of snapshot.files) {
      counts.set(file.workId, (counts.get(file.workId) ?? 0) + 1);
    }
    return counts;
  }, [snapshot]);

  if (isLoading || showSkeleton) {
    if (showSkeleton) {
      return (
        <SkeletonScreen label={LOADING_LABELS.new} className={styles.page}>
          <h1 className={styles.title}>{NAV_LABELS.new}</h1>
          <ActivitySkeleton />
        </SkeletonScreen>
      );
    }

    return (
      <section className={styles.page} aria-busy="true">
        <h1 className={styles.title}>{NAV_LABELS.new}</h1>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{NAV_LABELS.new}</h1>

      {entries.length === 0 ? (
        <div className={styles.emptyWrapper}>
          <EmptyState
            icon={<IconSparkle size={28} />}
            title={NEW_LABELS.empty}
            action={
              <Button variant="primary" onClick={() => void navigate(ROUTES.import)}>
                {NEW_LABELS.importFiles}
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <ActivityList
            items={entries}
            getKey={entryKey}
            getIso={entryIso}
            now={now}
            renderItem={(entry) => (
              <NewRow
                entry={entry}
                showFileLabel={shouldShowFileLabel(entry.file, entry.work, fileCountByWorkId)}
                now={now}
              />
            )}
          />

          {snapshot.files.length === ACTIVITY_LIMIT ? (
            <p className={styles.capNote}>{ACTIVITY_LABELS.capNote(ACTIVITY_LIMIT)}</p>
          ) : null}
        </>
      )}
    </section>
  );
}

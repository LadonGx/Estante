import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useSearchParams } from 'react-router';
import { fileCountUnit, type WorkFile } from '@estante/shared';
import { LIBRARY_LABELS, NAV_LABELS, REMOVE_WORK_LABELS } from '../../constants/labels';
import { useAppSettings, useLibrarySnapshot } from '../../data/repos';
import { Button, Dialog, useDelayedLoading, useToast } from '../../ui';
import { ManageCategoriesDialog } from '../categories/manage-categories-dialog';
import { WorkCategoriesDialog } from '../categories/work-categories-dialog';
import { formatSize } from '../work/format-size';
import { TechnicalDetailsDialog } from '../work/technical-details-dialog';
import { saveGridDensity, saveLibrarySort } from '../settings/settings-feedback';
import { ContinueReadingStrip } from './continue-reading-strip';
import { deleteWorkWithFeedback, toggleWorkRead } from './library-feedback';
import { LibraryEmpty } from './library-empty';
import { LibraryGrid } from './library-grid';
import { LibrarySkeleton } from './library-skeleton';
import { LibraryTabs, libraryTabName, libraryTabToId } from './library-tabs';
import { LibraryToolbar, type GridDensity } from './library-toolbar';
import {
  buildLibraryEntries,
  parseLibraryTab,
  selectContinueReading,
  selectLibrary,
  type LibraryEntry,
  type LibrarySort,
} from './queries';
import { writeLibrarySkeletonHint } from './skeleton-hint';
import styles from './library-page.module.css';

interface DeleteTarget {
  id: string;
  title: string;
  /** The files when asked: what is shown if the work leaves the snapshot under the dialog. */
  files: readonly WorkFile[];
}

interface DetailsTarget {
  workId: string;
  fileId: string;
}

const EMPTY_CATEGORIES: never[] = [];
const NO_FILES: readonly WorkFile[] = [];

export function LibraryPage(): ReactElement {
  const snapshot = useLibrarySnapshot();
  const settings = useAppSettings();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [manageCategoriesOpen, setManageCategoriesOpen] = useState(false);
  const [categoriesWorkId, setCategoriesWorkId] = useState<string | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<DetailsTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const mountedRef = useRef(true);
  const deleteTargetRef = useRef<DeleteTarget | null>(null);

  useEffect(() => {
    deleteTargetRef.current = deleteTarget;
  }, [deleteTarget]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isLoading = snapshot === undefined || settings === undefined;
  const showSkeleton = useDelayedLoading(isLoading);

  useEffect(() => {
    if (import.meta.env.DEV) {
      void import('./dev-seed');
    }
  }, []);

  const categories = snapshot?.categories ?? EMPTY_CATEGORIES;
  const entries = useMemo(() => (snapshot ? buildLibraryEntries(snapshot) : []), [snapshot]);

  const filesByWorkId = useMemo(() => {
    const map = new Map<string, WorkFile[]>();
    if (!snapshot) return map;
    for (const file of snapshot.files) {
      const list = map.get(file.workId);
      if (list) {
        list.push(file);
      } else {
        map.set(file.workId, [file]);
      }
    }
    return map;
  }, [snapshot]);

  const abaParam = searchParams.get('aba');
  const search = searchParams.get('q') ?? '';
  const activeTab = useMemo(() => parseLibraryTab(abaParam, categories), [abaParam, categories]);

  const density: GridDensity = settings?.gridDensity ?? 'comfortable';
  const sort: LibrarySort = settings?.librarySort ?? 'title';
  const showContinueReading = settings?.showContinueReading ?? true;

  // Unknown `aba` or a deleted category falls back to `Todos` and strips `aba` with `replace`.
  useEffect(() => {
    if (snapshot === undefined) return;
    if (abaParam === null) return;
    if (activeTab.type !== 'all') return;

    setSearchParams(
      (prev) => {
        if (!prev.has('aba')) return prev;
        const next = new URLSearchParams(prev);
        next.delete('aba');
        return next;
      },
      { replace: true },
    );
  }, [snapshot, abaParam, activeTab.type, setSearchParams]);

  const continueReadingEntries = useMemo(() => selectContinueReading(entries), [entries]);
  const visibleEntries = useMemo(
    () => selectLibrary(entries, { tab: activeTab, search, sort }),
    [entries, activeTab, search, sort],
  );

  const categoriesEntry = useMemo(
    () =>
      categoriesWorkId !== null
        ? (entries.find((entry) => entry.work.id === categoriesWorkId) ?? null)
        : null,
    [entries, categoriesWorkId],
  );

  const handleSelectTab = useCallback(
    (tabId: string) => {
      const nextAba = tabId === 'all' ? null : tabId;
      if (searchParams.get('aba') === nextAba) return;
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (nextAba === null) {
          next.delete('aba');
        } else {
          next.set('aba', nextAba);
        }
        return next;
      });
    },
    [searchParams, setSearchParams],
  );

  const handleClearSearch = useCallback(() => {
    setSearchParams(
      (prev) => {
        if (!prev.has('q')) return prev;
        const next = new URLSearchParams(prev);
        next.delete('q');
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  const handleShowAll = useCallback(() => handleSelectTab('all'), [handleSelectTab]);

  const hasWorks = entries.length > 0;
  const hasSearch = search.trim() !== '';
  const hasContinueWithoutSearch =
    hasWorks && showContinueReading && continueReadingEntries.length > 0;

  useEffect(() => {
    if (isLoading) return;
    writeLibrarySkeletonHint({
      empty: !hasWorks,
      hasContinue: hasContinueWithoutSearch,
      density,
    });
  }, [isLoading, hasWorks, hasContinueWithoutSearch, density]);

  const handleDensityChange = useCallback(
    (nextDensity: GridDensity) => {
      saveGridDensity(nextDensity, toast);
    },
    [toast],
  );

  const handleSortChange = useCallback(
    (nextSort: LibrarySort) => {
      saveLibrarySort(nextSort, toast);
    },
    [toast],
  );

  const handleOpenCategories = useCallback((entry: LibraryEntry) => {
    setCategoriesWorkId(entry.work.id);
  }, []);

  const handleToggleRead = useCallback(
    (entry: LibraryEntry, markAsRead: boolean) => {
      const fileIds = (filesByWorkId.get(entry.work.id) ?? [entry.current.file]).map(
        (file) => file.id,
      );
      toggleWorkRead({
        workId: entry.work.id,
        title: entry.work.title,
        fileIds,
        markAsRead,
        toast,
      });
    },
    [filesByWorkId, toast],
  );

  const handleShowDetails = useCallback((entry: LibraryEntry) => {
    setDetailsTarget({ workId: entry.work.id, fileId: entry.current.file.id });
  }, []);

  const handleRequestDelete = useCallback(
    (entry: LibraryEntry) => {
      setDeleteTarget({
        id: entry.work.id,
        title: entry.work.title,
        files: filesByWorkId.get(entry.work.id) ?? [entry.current.file],
      });
    },
    [filesByWorkId],
  );

  const handleConfirmDelete = useCallback(() => {
    if (!deleteTarget || isDeleting) return;
    const targetId = deleteTarget.id;
    deleteWorkWithFeedback(targetId, toast, {
      onStart: () => {
        if (mountedRef.current && deleteTargetRef.current?.id === targetId) {
          setIsDeleting(true);
        }
      },
      onSuccess: () => {
        if (mountedRef.current && deleteTargetRef.current?.id === targetId) {
          setDeleteTarget(null);
        }
      },
      onFinally: () => {
        if (mountedRef.current) {
          setIsDeleting(false);
        }
      },
    });
  }, [deleteTarget, isDeleting, toast]);

  const handleCloseDelete = useCallback(() => {
    if (isDeleting) return;
    setDeleteTarget(null);
  }, [isDeleting]);

  if (isLoading || showSkeleton) {
    if (showSkeleton) {
      return (
        <section className={styles.page}>
          <h1 className="visually-hidden">{NAV_LABELS.library}</h1>
          <LibrarySkeleton hasSearch={hasSearch} />
        </section>
      );
    }

    return (
      <section className={styles.page} aria-busy="true">
        <h1 className="visually-hidden">{NAV_LABELS.library}</h1>
      </section>
    );
  }

  const showStrip = hasContinueWithoutSearch && !hasSearch;
  const activeTabId = libraryTabToId(activeTab);
  const detailsFiles = detailsTarget
    ? (filesByWorkId.get(detailsTarget.workId) ?? NO_FILES)
    : NO_FILES;
  const deleteFiles = deleteTarget
    ? (filesByWorkId.get(deleteTarget.id) ?? deleteTarget.files)
    : NO_FILES;

  return (
    <section className={styles.page}>
      {!hasWorks ? (
        <>
          <h1 className="visually-hidden">{NAV_LABELS.library}</h1>
          <LibraryEmpty
            variant="empty-library"
            savedComicKind={settings?.defaultComicKind ?? 'comic'}
          />
        </>
      ) : (
        <>
          {showStrip ? <ContinueReadingStrip entries={continueReadingEntries} /> : null}

          <LibraryTabs
            categories={categories}
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            onManageCategories={() => setManageCategoriesOpen(true)}
            idPrefix="library"
          />

          <div className={styles.header}>
            <div className={styles.titleGroup}>
              <h1 className={styles.title}>{NAV_LABELS.library}</h1>
              <span className={styles.count}>
                {LIBRARY_LABELS.workCount(visibleEntries.length)}
              </span>
            </div>
            <LibraryToolbar
              density={density}
              onDensityChange={handleDensityChange}
              sort={sort}
              onSortChange={handleSortChange}
              onManageCategories={() => setManageCategoriesOpen(true)}
            />
          </div>

          <div
            id={`library-panel-${activeTabId}`}
            role="tabpanel"
            aria-labelledby={`library-tab-${activeTabId}`}
          >
            {visibleEntries.length > 0 ? (
              <LibraryGrid
                entries={visibleEntries}
                density={density}
                scrollMarginKey={`${showStrip ? 1 : 0}:${categories.length}`}
                onOpenCategories={handleOpenCategories}
                onToggleRead={handleToggleRead}
                onShowDetails={handleShowDetails}
                onRequestDelete={handleRequestDelete}
              />
            ) : hasSearch ? (
              <LibraryEmpty
                variant="no-results"
                term={search.trim()}
                onClearSearch={handleClearSearch}
              />
            ) : (
              <LibraryEmpty
                variant="empty-tab"
                name={libraryTabName(activeTab, categories)}
                isCategory={activeTab.type === 'category'}
                onShowAll={handleShowAll}
              />
            )}
          </div>
        </>
      )}

      <ManageCategoriesDialog
        open={manageCategoriesOpen}
        onClose={() => setManageCategoriesOpen(false)}
        categories={categories}
      />

      <WorkCategoriesDialog
        open={categoriesEntry !== null}
        onClose={() => setCategoriesWorkId(null)}
        workId={categoriesEntry?.work.id ?? ''}
        workTitle={categoriesEntry?.work.title ?? ''}
        categories={categories}
        selectedIds={categoriesEntry?.categoryIds ?? []}
      />

      <TechnicalDetailsDialog
        files={detailsFiles}
        initialFileId={detailsTarget?.fileId}
        onClose={() => setDetailsTarget(null)}
      />

      <Dialog
        open={deleteTarget !== null}
        onClose={handleCloseDelete}
        title={deleteTarget ? REMOVE_WORK_LABELS.title(deleteTarget.title) : ''}
        footer={
          <>
            <Button variant="ghost" onClick={handleCloseDelete} disabled={isDeleting}>
              {REMOVE_WORK_LABELS.cancel}
            </Button>
            <Button
              variant="primary"
              className={styles.dangerButton}
              onClick={handleConfirmDelete}
              busy={isDeleting}
            >
              {REMOVE_WORK_LABELS.confirm}
            </Button>
          </>
        }
      >
        <p className={styles.confirmMessage}>
          {deleteTarget
            ? REMOVE_WORK_LABELS.description(
                fileCountUnit(deleteFiles),
                deleteFiles.length,
                formatSize(deleteFiles.reduce((total, file) => total + file.sizeBytes, 0)),
              )
            : ''}
        </p>
      </Dialog>
    </section>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { useSearchParams } from 'react-router';
import { CONFIRM_LABELS, NAV_LABELS, WORK_MENU_LABELS } from '../../constants/labels';
import { initAppSettings } from '../../data/app-settings-init';
import {
  appSettingsRepo,
  progressRepo,
  useAppSettings,
  useLibrarySnapshot,
  workRepo,
} from '../../data/repos';
import { Button, Dialog } from '../../ui';
import { ManageCategoriesDialog } from '../categories/manage-categories-dialog';
import { WorkCategoriesDialog } from '../categories/work-categories-dialog';
import { ContinueReadingStrip } from './continue-reading-strip';
import { LibraryEmpty } from './library-empty';
import { LibraryGrid } from './library-grid';
import { LibraryTabs, libraryTabToId } from './library-tabs';
import { LibraryToolbar, type GridDensity } from './library-toolbar';
import {
  buildLibraryEntries,
  parseLibraryTab,
  selectContinueReading,
  selectLibrary,
  type LibraryEntry,
  type LibrarySort,
} from './queries';
import styles from './library-page.module.css';

interface DeleteTarget {
  id: string;
  title: string;
}

const EMPTY_CATEGORIES: never[] = [];

export function LibraryPage(): ReactElement {
  const snapshot = useLibrarySnapshot();
  const settings = useAppSettings();
  const [searchParams, setSearchParams] = useSearchParams();

  const [manageCategoriesOpen, setManageCategoriesOpen] = useState(false);
  const [categoriesWorkId, setCategoriesWorkId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (import.meta.env.DEV) {
      void import('./dev-seed');
    }
  }, []);

  const categories = snapshot?.categories ?? EMPTY_CATEGORIES;
  const entries = useMemo(() => (snapshot ? buildLibraryEntries(snapshot) : []), [snapshot]);

  const fileIdsByWorkId = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!snapshot) return map;
    for (const file of snapshot.files) {
      const list = map.get(file.workId);
      if (list) {
        list.push(file.id);
      } else {
        map.set(file.workId, [file.id]);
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

  const handleDensityChange = useCallback((nextDensity: GridDensity) => {
    void initAppSettings()
      .then(() => appSettingsRepo.update({ gridDensity: nextDensity }))
      .catch((error: unknown) => console.error('Could not save grid density', error));
  }, []);

  const handleSortChange = useCallback((nextSort: LibrarySort) => {
    void initAppSettings()
      .then(() => appSettingsRepo.update({ librarySort: nextSort }))
      .catch((error: unknown) => console.error('Could not save library sort', error));
  }, []);

  const handleOpenCategories = useCallback((entry: LibraryEntry) => {
    setCategoriesWorkId(entry.work.id);
  }, []);

  const handleToggleRead = useCallback(
    (entry: LibraryEntry, markAsRead: boolean) => {
      const fileIds = fileIdsByWorkId.get(entry.work.id) ?? [entry.current.file.id];
      const action = markAsRead ? progressRepo.markRead(fileIds) : progressRepo.markUnread(fileIds);
      void action.catch((error: unknown) =>
        console.error('Could not update reading state for work', error),
      );
    },
    [fileIdsByWorkId],
  );

  const handleRequestDelete = useCallback((entry: LibraryEntry) => {
    setDeleteTarget({ id: entry.work.id, title: entry.work.title });
  }, []);

  const handleConfirmDelete = useCallback(() => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    void workRepo
      .softDeleteWork(deleteTarget.id)
      .then(() => {
        setDeleteTarget(null);
      })
      .catch((error: unknown) => console.error('Could not delete work', error))
      .finally(() => {
        setIsDeleting(false);
      });
  }, [deleteTarget, isDeleting]);

  const handleCloseDelete = useCallback(() => {
    if (isDeleting) return;
    setDeleteTarget(null);
  }, [isDeleting]);

  if (snapshot === undefined) {
    return (
      <section className={styles.page}>
        <h1 className="visually-hidden">{NAV_LABELS.library}</h1>
      </section>
    );
  }

  const hasWorks = entries.length > 0;
  const hasSearch = search.trim() !== '';
  const showStrip =
    hasWorks && showContinueReading && !hasSearch && continueReadingEntries.length > 0;
  const activeTabId = libraryTabToId(activeTab);

  return (
    <section className={styles.page}>
      <h1 className="visually-hidden">{NAV_LABELS.library}</h1>

      {!hasWorks ? (
        <LibraryEmpty variant="empty-library" />
      ) : (
        <>
          {showStrip ? <ContinueReadingStrip entries={continueReadingEntries} /> : null}

          <div className={styles.controls}>
            <LibraryTabs
              categories={categories}
              activeTab={activeTab}
              onSelectTab={handleSelectTab}
              onManageCategories={() => setManageCategoriesOpen(true)}
              idPrefix="library"
            />
            <LibraryToolbar
              density={density}
              onDensityChange={handleDensityChange}
              sort={sort}
              onSortChange={handleSortChange}
            />
          </div>

          <div
            id={`library-panel-${activeTabId}`}
            role="tabpanel"
            aria-labelledby={`library-tab-${activeTabId}`}
          >
            {visibleEntries.length === 0 ? (
              <LibraryEmpty
                variant="no-results"
                hasSearch={hasSearch}
                onClearSearch={handleClearSearch}
              />
            ) : (
              <LibraryGrid
                entries={visibleEntries}
                density={density}
                scrollMarginKey={`${showStrip ? 1 : 0}:${categories.length}`}
                onOpenCategories={handleOpenCategories}
                onToggleRead={handleToggleRead}
                onRequestDelete={handleRequestDelete}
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

      <Dialog
        open={deleteTarget !== null}
        onClose={handleCloseDelete}
        title={WORK_MENU_LABELS.delete}
        footer={
          <>
            <Button variant="secondary" onClick={handleCloseDelete} disabled={isDeleting}>
              {CONFIRM_LABELS.cancel}
            </Button>
            <Button
              variant="primary"
              className={styles.dangerButton}
              onClick={handleConfirmDelete}
              disabled={isDeleting}
            >
              {CONFIRM_LABELS.confirm}
            </Button>
          </>
        }
      >
        <p className={styles.confirmMessage}>
          {deleteTarget ? CONFIRM_LABELS.deleteWork(deleteTarget.title) : ''}
        </p>
      </Dialog>
    </section>
  );
}

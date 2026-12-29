import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import {
  resolveCurrentWorkFile,
  sortWorkFiles,
  type Progress,
  type Work,
  type WorkFile,
} from '@estante/shared';
import { DESKTOP_QUERY, useMediaQuery } from '../../app/use-media-query';
import { FILE_LIST_LABELS } from '../../constants/labels';
import {
  Button,
  EmptyState,
  IconButton,
  IconSearch,
  IconSelect,
  Tabs,
  type TabItem,
} from '../../ui';
import { ConfirmDeleteDialog } from './confirm-delete-dialog';
import { FileRow } from './file-row';
import { MoveToWorkDialog } from './move-to-work-dialog';
import { SelectionBar } from './selection-bar';
import { TechnicalDetailsDialog } from './technical-details-dialog';
import { IconCheck, IconSort } from './work-icons';
import styles from './file-list.module.css';

export interface FileListProps {
  files: WorkFile[];
  progress: Progress[];
  currentWorkId: string;
  busy: boolean;
  /** Incrementing this closes any open dialog and exits selection mode (e.g. after a toast retry). */
  resetKey?: number;
  onMarkRead: (fileIds: string[]) => Promise<boolean | void>;
  onMarkUnread: (fileIds: string[]) => Promise<boolean | void>;
  onMove: (fileIds: string[], target: Work) => Promise<boolean | void>;
  onSplit: (fileIds: string[]) => Promise<boolean | void>;
  onDelete: (fileIds: string[]) => Promise<boolean | void>;
}

type FileFilter = 'all' | 'unread';
type FileTab = 'chapters' | 'volumes';

const PHONE_SEARCH_THRESHOLD = 20;

const FILTER_OPTIONS: readonly { value: FileFilter; label: string }[] = [
  { value: 'all', label: FILE_LIST_LABELS.filterAll },
  { value: 'unread', label: FILE_LIST_LABELS.filterUnread },
];

const TAB_ITEMS: TabItem[] = [
  { id: 'chapters', label: FILE_LIST_LABELS.chapters },
  { id: 'volumes', label: FILE_LIST_LABELS.volumes },
];

type FileListDialog =
  | { type: 'move'; fileIds: string[] }
  | { type: 'technical'; file: WorkFile }
  | { type: 'delete'; fileIds: string[]; title: string; message: string }
  | null;

export function isLooseVolume(file: Pick<WorkFile, 'volume' | 'number'>): boolean {
  return file.volume !== null && file.number === null;
}

/**
 * Heading rule (spec 06 / 16): single file -> `Arquivo`; more than half of the active files with
 * `number !== null` -> `Capítulos`; else more than half with `volume !== null` -> `Volumes`; else
 * `Arquivos`.
 */
export function getFileListHeading(files: readonly WorkFile[]): string {
  const total = files.length;
  const withNumber = files.filter((file) => file.number !== null).length;
  if (withNumber * 2 > total) {
    return FILE_LIST_LABELS.chapters;
  }
  const withVolume = files.filter((file) => file.volume !== null).length;
  if (withVolume * 2 > total) {
    return FILE_LIST_LABELS.volumes;
  }
  return FILE_LIST_LABELS.files;
}

function normalizeNumberQuery(raw: string): string {
  return raw
    .trim()
    .replace(',', '.')
    .replace(/^0+(?=\d)/, '');
}

function matchesNumberQuery(value: number | null, normalizedQuery: string): boolean {
  if (normalizedQuery.length === 0) return true;
  if (value === null) return false;
  return String(value).startsWith(normalizedQuery);
}

function initialTabFor(
  sortedFiles: readonly WorkFile[],
  progressByFileId: ReadonlyMap<string, Progress>,
): FileTab {
  const current = resolveCurrentWorkFile(sortedFiles, progressByFileId);
  return current !== null && isLooseVolume(current.file) ? 'volumes' : 'chapters';
}

/**
 * Presentational file list of the work details screen: tabs/heading, filter, search by number,
 * sort, rows, selection mode and its dialogs. Every write goes through callbacks owned by the page.
 */
export function FileList({
  files,
  progress,
  currentWorkId,
  busy,
  resetKey = 0,
  onMarkRead,
  onMarkUnread,
  onMove,
  onSplit,
  onDelete,
}: FileListProps): ReactElement {
  const headingId = useId();
  const tabsIdPrefix = useId();
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const isPhone = !isDesktop;

  const sortedFiles = useMemo(() => sortWorkFiles(files), [files]);
  const progressByFileId = useMemo(
    () => new Map(progress.map((row) => [row.workFileId, row])),
    [progress],
  );
  const currentWorkFile = useMemo(
    () => resolveCurrentWorkFile(sortedFiles, progressByFileId),
    [sortedFiles, progressByFileId],
  );
  const currentFileId =
    currentWorkFile !== null && currentWorkFile.mode === 'continue'
      ? currentWorkFile.file.id
      : null;

  const isSingleFile = sortedFiles.length === 1;
  const hasTabs = useMemo(
    () =>
      sortedFiles.length > 1 &&
      sortedFiles.some(isLooseVolume) &&
      sortedFiles.some((file) => file.number !== null),
    [sortedFiles],
  );

  const [activeTab, setActiveTab] = useState<FileTab>(() =>
    initialTabFor(sortedFiles, progressByFileId),
  );
  const [prevWorkId, setPrevWorkId] = useState(currentWorkId);
  const [prevHasTabs, setPrevHasTabs] = useState(hasTabs);
  const [filter, setFilter] = useState<FileFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortDescending, setSortDescending] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [dialog, setDialog] = useState<FileListDialog>(null);
  const [pending, setPending] = useState(false);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  const inFlightRef = useRef(false);
  const selectionModeRef = useRef(selectionMode);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const filterOptionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Entering or leaving selection mode unmounts the focused button: move focus to its replacement.
  const moveFocusOnModeChangeRef = useRef(false);

  if (currentWorkId !== prevWorkId || hasTabs !== prevHasTabs) {
    setPrevWorkId(currentWorkId);
    setPrevHasTabs(hasTabs);
    if (hasTabs) {
      setActiveTab(initialTabFor(sortedFiles, progressByFileId));
    }
    if (currentWorkId !== prevWorkId) {
      setFilter('all');
      setSearchQuery('');
      setSortDescending(false);
      setSelectionMode(false);
      setSelectedIds(new Set());
      setDialog(null);
    }
  }

  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey);
    setDialog(null);
    setSelectionMode(false);
    setSelectedIds(new Set());
  }

  if (isSingleFile && selectionMode) {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }

  useEffect(() => {
    selectionModeRef.current = selectionMode;
  }, [selectionMode]);

  useEffect(() => {
    if (!moveFocusOnModeChangeRef.current) return;
    moveFocusOnModeChangeRef.current = false;
    const target = selectionMode ? 'cancel' : 'select';
    toolbarRef.current
      ?.querySelector<HTMLButtonElement>(`[data-selection-focus="${target}"]`)
      ?.focus();
  }, [selectionMode]);

  const isBusy = busy || pending;

  const heading = useMemo(
    () => (isSingleFile ? FILE_LIST_LABELS.file : getFileListHeading(sortedFiles)),
    [isSingleFile, sortedFiles],
  );

  const searchByVolume = hasTabs ? activeTab === 'volumes' : heading === FILE_LIST_LABELS.volumes;
  const showSearchField =
    !isSingleFile && (!isPhone || sortedFiles.length > PHONE_SEARCH_THRESHOLD);
  const effectiveSearchQuery = showSearchField ? searchQuery : '';
  const trimmedSearch = effectiveSearchQuery.trim();
  const normalizedSearch = normalizeNumberQuery(effectiveSearchQuery);

  const tabFiles = useMemo(() => {
    if (!hasTabs) return sortedFiles;
    return activeTab === 'volumes'
      ? sortedFiles.filter(isLooseVolume)
      : sortedFiles.filter((file) => !isLooseVolume(file));
  }, [hasTabs, activeTab, sortedFiles]);

  // Default ascending is `sortWorkFiles`, filtered; descending is its reverse.
  const orderedFiles = useMemo(
    () => (sortDescending ? [...tabFiles].reverse() : tabFiles),
    [tabFiles, sortDescending],
  );

  const visibleFiles = useMemo(() => {
    if (isSingleFile) return sortedFiles;
    let list = orderedFiles;
    if (filter === 'unread') {
      list = list.filter((file) => progressByFileId.get(file.id)?.completed !== true);
    }
    if (normalizedSearch.length > 0) {
      list = list.filter((file) =>
        matchesNumberQuery(searchByVolume ? file.volume : file.number, normalizedSearch),
      );
    }
    return list;
  }, [
    isSingleFile,
    sortedFiles,
    orderedFiles,
    filter,
    progressByFileId,
    normalizedSearch,
    searchByVolume,
  ]);

  // Only selected ids that still exist and are visible count for the bar and bulk actions.
  const selectedFileIds = useMemo(() => {
    const visibleIds = new Set(visibleFiles.map((file) => file.id));
    return sortedFiles
      .filter((file) => visibleIds.has(file.id) && selectedIds.has(file.id))
      .map((file) => file.id);
  }, [sortedFiles, visibleFiles, selectedIds]);

  const closeDialog = useCallback((): void => {
    if (inFlightRef.current) return;
    setDialog(null);
  }, []);

  const runAction = useCallback(async (action: () => Promise<boolean | void>): Promise<void> => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setPending(true);
    let succeeded = true;
    try {
      const result = await action();
      if (result === false) succeeded = false;
    } catch {
      // The page catches repo errors and shows the toast; callbacks never reject by contract.
      succeeded = false;
    } finally {
      inFlightRef.current = false;
      setPending(false);
      // On failure, keep the dialog open and usable alongside the error toast.
      if (succeeded) {
        setDialog(null);
        if (selectionModeRef.current) {
          moveFocusOnModeChangeRef.current = true;
          setSelectionMode(false);
          setSelectedIds(new Set());
        }
      }
    }
  }, []);

  function handleTabChange(nextId: string): void {
    const nextTab: FileTab = nextId === 'volumes' ? 'volumes' : 'chapters';
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setSearchQuery('');
    setSelectedIds(new Set());
    if (selectionMode) {
      setSelectionMode(false);
    }
  }

  function handleFilterChange(nextFilter: FileFilter): void {
    if (nextFilter === filter) return;
    setFilter(nextFilter);
    if (nextFilter === 'unread') {
      setSelectedIds((previous) => {
        const unreadIds = new Set(
          sortedFiles
            .filter((file) => progressByFileId.get(file.id)?.completed !== true)
            .map((file) => file.id),
        );
        const next = new Set([...previous].filter((id) => unreadIds.has(id)));
        return next.size === previous.size ? previous : next;
      });
    }
  }

  function handleFilterKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % FILTER_OPTIONS.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + FILTER_OPTIONS.length) % FILTER_OPTIONS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = FILTER_OPTIONS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextOption = FILTER_OPTIONS[nextIndex];
    if (!nextOption) return;
    handleFilterChange(nextOption.value);
    filterOptionRefs.current[nextIndex]?.focus();
  }

  function enterSelectionMode(): void {
    if (isBusy) return;
    moveFocusOnModeChangeRef.current = true;
    setSelectionMode(true);
    setSelectedIds(new Set());
  }

  function leaveSelectionMode(): void {
    if (inFlightRef.current) return;
    moveFocusOnModeChangeRef.current = true;
    setSelectionMode(false);
    setSelectedIds(new Set());
  }

  function toggleSelected(fileId: string): void {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(fileId)) {
        next.delete(fileId);
      } else {
        next.add(fileId);
      }
      return next;
    });
  }

  function selectAllVisible(): void {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      for (const file of visibleFiles) {
        next.add(file.id);
      }
      return next;
    });
  }

  function handleSingleMarkRead(fileIds: string[]): void {
    if (fileIds.length === 0 || isBusy) return;
    void runAction(() => onMarkRead(fileIds));
  }

  function handleSingleMarkUnread(fileIds: string[]): void {
    if (fileIds.length === 0 || isBusy) return;
    void runAction(() => onMarkUnread(fileIds));
  }

  function openMoveDialog(fileIds: string[]): void {
    if (fileIds.length === 0 || isBusy) return;
    setDialog({ type: 'move', fileIds });
  }

  function handleSplit(fileIds: string[]): void {
    // Compare against ALL files of the work, not only the current tab.
    if (fileIds.length === 0 || fileIds.length >= sortedFiles.length || isBusy) return;
    void runAction(() => onSplit(fileIds));
  }

  function openTechnicalDetails(file: WorkFile): void {
    setDialog({ type: 'technical', file });
  }

  function openSingleDelete(file: WorkFile): void {
    if (isBusy) return;
    setDialog({
      type: 'delete',
      fileIds: [file.id],
      title: FILE_LIST_LABELS.deleteFile,
      message: FILE_LIST_LABELS.confirmDeleteFile(file.label),
    });
  }

  function handleBulkMove(): void {
    openMoveDialog(selectedFileIds);
  }

  function handleBulkSplit(): void {
    handleSplit(selectedFileIds);
  }

  function handleBulkMarkRead(): void {
    handleSingleMarkRead(selectedFileIds);
  }

  function handleBulkMarkUnread(): void {
    handleSingleMarkUnread(selectedFileIds);
  }

  function handleBulkDelete(): void {
    if (selectedFileIds.length === 0 || isBusy) return;
    setDialog({
      type: 'delete',
      fileIds: selectedFileIds,
      title: FILE_LIST_LABELS.delete,
      message: FILE_LIST_LABELS.confirmDeleteFiles(selectedFileIds.length),
    });
  }

  function handleMoveConfirm(target: Work): void {
    if (dialog?.type !== 'move') return;
    const { fileIds } = dialog;
    void runAction(() => onMove(fileIds, target));
  }

  function handleDeleteConfirm(): void {
    if (dialog?.type !== 'delete') return;
    const { fileIds } = dialog;
    void runAction(() => onDelete(fileIds));
  }

  const showNoNumberMessage =
    !isSingleFile && trimmedSearch.length > 0 && visibleFiles.length === 0;
  const showAllReadMessage =
    !isSingleFile && trimmedSearch.length === 0 && filter === 'unread' && visibleFiles.length === 0;

  const searchPlaceholder = searchByVolume
    ? FILE_LIST_LABELS.searchVolume
    : FILE_LIST_LABELS.searchChapter;

  const panelBody = (
    <>
      {!isSingleFile ? (
        <div className={styles.toolbar}>
          <div
            className={styles.filterGroup}
            role="radiogroup"
            aria-label={FILE_LIST_LABELS.filter}
          >
            {FILTER_OPTIONS.map((option, index) => {
              const checked = option.value === filter;
              return (
                <button
                  key={option.value}
                  ref={(element) => {
                    filterOptionRefs.current[index] = element;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  className={
                    checked
                      ? `${styles.filterOption} ${styles.filterOptionSelected}`
                      : styles.filterOption
                  }
                  onClick={() => handleFilterChange(option.value)}
                  onKeyDown={(event) => handleFilterKeyDown(event, index)}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div ref={toolbarRef} className={styles.toolbarRight}>
            {showSearchField ? (
              <div className={styles.searchWrap}>
                <IconSearch size={16} className={styles.searchIcon} />
                <input
                  type="search"
                  inputMode="decimal"
                  className={styles.searchInput}
                  value={searchQuery}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>
            ) : null}

            <IconButton
              label={
                sortDescending ? FILE_LIST_LABELS.sortDescending : FILE_LIST_LABELS.sortAscending
              }
              className={styles.iconActionButton}
              aria-pressed={sortDescending}
              onClick={() => setSortDescending((previous) => !previous)}
            >
              <IconSort size={18} />
            </IconButton>

            {selectionMode ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles.modeButton}
                  onClick={selectAllVisible}
                  disabled={isBusy || visibleFiles.length === 0}
                >
                  {FILE_LIST_LABELS.selectAll}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles.modeButton}
                  data-selection-focus="cancel"
                  onClick={leaveSelectionMode}
                  disabled={isBusy}
                >
                  {FILE_LIST_LABELS.cancel}
                </Button>
              </>
            ) : isPhone ? (
              <IconButton
                label={FILE_LIST_LABELS.select}
                className={styles.iconActionButton}
                data-selection-focus="select"
                onClick={enterSelectionMode}
                disabled={isBusy}
              >
                <IconSelect size={18} />
              </IconButton>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                className={styles.selectButton}
                data-selection-focus="select"
                onClick={enterSelectionMode}
                disabled={isBusy}
              >
                {FILE_LIST_LABELS.select}
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {showNoNumberMessage ? (
        <EmptyState
          icon={<IconSearch size={28} />}
          title={FILE_LIST_LABELS.noNumber(trimmedSearch)}
        />
      ) : showAllReadMessage ? (
        <EmptyState icon={<IconCheck size={28} />} title={FILE_LIST_LABELS.allRead} />
      ) : (
        <ul className={styles.list}>
          {visibleFiles.map((file) => (
            <FileRow
              key={file.id}
              file={file}
              progress={progressByFileId.get(file.id) ?? null}
              isCurrent={currentFileId === file.id}
              selectionMode={!isSingleFile && selectionMode}
              selected={selectedIds.has(file.id)}
              busy={isBusy}
              showSplit={sortedFiles.length >= 2}
              onToggleSelected={toggleSelected}
              onMarkRead={handleSingleMarkRead}
              onMarkUnread={handleSingleMarkUnread}
              onOpenDetails={openTechnicalDetails}
              onOpenMove={openMoveDialog}
              onOpenSplit={handleSplit}
              onOpenDelete={openSingleDelete}
            />
          ))}
        </ul>
      )}
    </>
  );

  return (
    <section
      className={styles.section}
      aria-labelledby={hasTabs ? undefined : headingId}
      aria-label={hasTabs ? FILE_LIST_LABELS.tabs : undefined}
    >
      <div className={styles.header}>
        {hasTabs ? (
          <Tabs
            items={TAB_ITEMS}
            value={activeTab}
            onChange={handleTabChange}
            aria-label={FILE_LIST_LABELS.tabs}
            idPrefix={tabsIdPrefix}
            variant="headings"
          />
        ) : (
          <h2 id={headingId} className={styles.heading}>
            {heading}
          </h2>
        )}
      </div>

      {hasTabs ? (
        <div
          role="tabpanel"
          id={`${tabsIdPrefix}-panel-${activeTab}`}
          aria-labelledby={`${tabsIdPrefix}-tab-${activeTab}`}
          className={styles.panel}
        >
          {panelBody}
        </div>
      ) : (
        <div className={styles.panel}>{panelBody}</div>
      )}

      {!isSingleFile && selectionMode ? (
        <SelectionBar
          selectedCount={selectedFileIds.length}
          totalCount={sortedFiles.length}
          busy={isBusy}
          onMove={handleBulkMove}
          onSplit={handleBulkSplit}
          onMarkRead={handleBulkMarkRead}
          onMarkUnread={handleBulkMarkUnread}
          onDelete={handleBulkDelete}
          onCancel={leaveSelectionMode}
        />
      ) : null}

      <MoveToWorkDialog
        open={dialog?.type === 'move'}
        currentWorkId={currentWorkId}
        busy={isBusy}
        onClose={closeDialog}
        onConfirm={handleMoveConfirm}
      />

      <TechnicalDetailsDialog
        files={dialog?.type === 'technical' ? [dialog.file] : []}
        onClose={closeDialog}
      />

      <ConfirmDeleteDialog
        open={dialog?.type === 'delete'}
        title={dialog?.type === 'delete' ? dialog.title : ''}
        message={dialog?.type === 'delete' ? dialog.message : ''}
        confirmLabel={FILE_LIST_LABELS.delete}
        busy={isBusy}
        onConfirm={handleDeleteConfirm}
        onClose={closeDialog}
      />
    </section>
  );
}

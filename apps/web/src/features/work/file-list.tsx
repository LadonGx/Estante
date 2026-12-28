import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { Progress, Work, WorkFile } from '@estante/shared';
import { FILE_LIST_LABELS } from '../../constants/labels';
import { Button, EmptyState, IconButton } from '../../ui';
import { SegmentedControl, type SegmentedOption } from '../reader/settings-panel/segmented-control';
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

const FILTER_OPTIONS: SegmentedOption<FileFilter>[] = [
  { value: 'all', label: FILE_LIST_LABELS.filterAll },
  { value: 'unread', label: FILE_LIST_LABELS.filterUnread },
];

type FileListDialog =
  | { type: 'move'; fileIds: string[] }
  | { type: 'technical'; file: WorkFile }
  | { type: 'delete'; fileIds: string[]; title: string; message: string }
  | null;

/**
 * Heading rule (spec 06): more than half of the active files with `number !== null` ->
 * `Capítulos`; else more than half with `volume !== null` -> `Volumes`; else `Arquivos`.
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

/**
 * Presentational file list of the work details screen: heading, filter, sort, rows, selection
 * mode and its dialogs. Every write goes through the callbacks owned by the page; this component
 * never touches `progressRepo` or `workRepo` (the move dialog only reads `workRepo.list()`).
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
  const [filter, setFilter] = useState<FileFilter>('all');
  const [sortDescending, setSortDescending] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [dialog, setDialog] = useState<FileListDialog>(null);
  const [pending, setPending] = useState(false);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  const inFlightRef = useRef(false);
  const selectionModeRef = useRef(selectionMode);
  const toolbarRef = useRef<HTMLDivElement>(null);
  // Entering or leaving selection mode unmounts the focused button: move focus to its replacement.
  const moveFocusOnModeChangeRef = useRef(false);

  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey);
    setDialog(null);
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

  const progressByFileId = useMemo(
    () => new Map(progress.map((row) => [row.workFileId, row])),
    [progress],
  );

  const heading = useMemo(() => getFileListHeading(files), [files]);

  // Default ascending is the order the files came in (`sortWorkFiles`); descending is its reverse.
  const orderedFiles = useMemo(
    () => (sortDescending ? [...files].reverse() : files),
    [files, sortDescending],
  );

  const visibleFiles = useMemo(
    () =>
      filter === 'unread'
        ? orderedFiles.filter((file) => progressByFileId.get(file.id)?.completed !== true)
        : orderedFiles,
    [orderedFiles, filter, progressByFileId],
  );

  // Only selected ids that still exist and are visible count for the bar and bulk actions.
  const selectedFileIds = useMemo(() => {
    const visibleIds = new Set(visibleFiles.map((file) => file.id));
    return files
      .filter((file) => visibleIds.has(file.id) && selectedIds.has(file.id))
      .map((file) => file.id);
  }, [files, visibleFiles, selectedIds]);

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

  function handleFilterChange(nextFilter: FileFilter): void {
    if (nextFilter === filter) return;
    setFilter(nextFilter);
    if (nextFilter === 'unread') {
      setSelectedIds((previous) => {
        const unreadIds = new Set(
          files
            .filter((file) => progressByFileId.get(file.id)?.completed !== true)
            .map((file) => file.id),
        );
        const next = new Set([...previous].filter((id) => unreadIds.has(id)));
        return next.size === previous.size ? previous : next;
      });
    }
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
    if (fileIds.length === 0 || fileIds.length >= files.length || isBusy) return;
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

  const showAllReadMessage = filter === 'unread' && visibleFiles.length === 0;

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <div className={styles.toolbar}>
        <div className={styles.toolbarLeft}>
          <h2 id={headingId} className={styles.heading}>
            {heading}
          </h2>
          <SegmentedControl
            label={FILE_LIST_LABELS.filter}
            options={FILTER_OPTIONS}
            value={filter}
            onChange={handleFilterChange}
            size="sm"
          />
        </div>

        <div ref={toolbarRef} className={styles.toolbarRight}>
          <IconButton
            label={
              sortDescending ? FILE_LIST_LABELS.sortDescending : FILE_LIST_LABELS.sortAscending
            }
            className={styles.sortButton}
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
                onClick={selectAllVisible}
                disabled={isBusy || visibleFiles.length === 0}
              >
                {FILE_LIST_LABELS.selectAll}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                data-selection-focus="cancel"
                onClick={leaveSelectionMode}
                disabled={isBusy}
              >
                {FILE_LIST_LABELS.cancel}
              </Button>
            </>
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

      {showAllReadMessage ? (
        <EmptyState icon={<IconCheck size={28} />} title={FILE_LIST_LABELS.allRead} />
      ) : (
        <ul className={styles.list}>
          {visibleFiles.map((file) => (
            <FileRow
              key={file.id}
              file={file}
              progress={progressByFileId.get(file.id) ?? null}
              selectionMode={selectionMode}
              selected={selectedIds.has(file.id)}
              busy={isBusy}
              showSplit={files.length >= 2}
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

      {selectionMode ? (
        <SelectionBar
          selectedCount={selectedFileIds.length}
          totalCount={files.length}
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

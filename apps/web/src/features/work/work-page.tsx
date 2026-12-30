import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  DEFAULT_READER_SETTINGS,
  resolveCurrentWorkFile,
  type Work,
  type WorkFile,
} from '@estante/shared';
import { ROUTES, workPath } from '../../app/routes';
import { SHEET_QUERY } from '../../app/use-media-query';
import {
  BACK_TO_LIBRARY,
  CONFIRM_LABELS,
  FEEDBACK_LABELS,
  METADATA_LABELS,
  WORK_LABELS,
} from '../../constants/labels';
import {
  useWorkDetails,
  workRepo,
  type ReaderSettingsValues,
  type WorkDetails,
} from '../../data/repos';
import { Button, Dialog, EmptyState, IconBook, Sheet, useDelayedLoading, useToast } from '../../ui';
import { WorkCategoriesDialog } from '../categories/work-categories-dialog';
import { MetadataDialog } from '../metadata/metadata-dialog';
import {
  ReaderSettingsForm,
  type ReaderSettingsSection,
} from '../reader/settings-panel/reader-settings-form';
import hostStyles from '../reader/settings-panel/settings-host.module.css';
import { ConfirmDeleteDialog } from './confirm-delete-dialog';
import { EditWorkDialog } from './edit-work-dialog';
import { FileList } from './file-list';
import { SynopsisCard } from './synopsis-card';
import { TechnicalDetailsDialog } from './technical-details-dialog';
import { useWorkRemoval } from './use-work-removal';
import { WorkDetailsCard } from './work-details-card';
import {
  deleteWorkFilesWithFeedback,
  markWorkFilesWithFeedback,
  moveWorkFilesWithFeedback,
  splitWorkFilesWithFeedback,
  workDeleteFilesToastKey,
  workDeleteToastKey,
  workMoveFilesToastKey,
} from './work-feedback';
import { WorkHero } from './work-hero';
import { IconChevronLeft } from './work-icons';
import { WorkSkeleton } from './work-skeleton';
import styles from './work-page.module.css';

function coversAllActiveFiles(
  activeFiles: readonly WorkFile[],
  fileIds: readonly string[],
): boolean {
  if (activeFiles.length === 0) return false;
  const selected = new Set(fileIds);
  return activeFiles.every((file) => selected.has(file.id));
}

function readSettingsModalForm(): 'dialog' | 'sheet' {
  return typeof window.matchMedia === 'function' && window.matchMedia(SHEET_QUERY).matches
    ? 'sheet'
    : 'dialog';
}

export function WorkPage(): ReactElement {
  const { workId } = useParams<{ workId: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const details = useWorkDetails(workId ?? '');
  const { removing, runRemoval } = useWorkRemoval(workId);

  // Keep the last loaded snapshot so deleting/emptying the current work never flashes not-found.
  const [lastDetails, setLastDetails] = useState<WorkDetails | null>(null);
  if (details && details !== lastDetails) {
    setLastDetails(details);
  }

  const [activeWorkId, setActiveWorkId] = useState(workId);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsForm, setSettingsForm] = useState<'dialog' | 'sheet'>('dialog');
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [metadataOpen, setMetadataOpen] = useState(false);
  const [fileDetailsOpen, setFileDetailsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [fileListResetKey, setFileListResetKey] = useState(0);
  const [actionBusy, setActionBusy] = useState(false);
  const actionBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const currentWorkIdRef = useRef<string | null>(null);
  const pageRef = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const synopsisRef = useRef<HTMLElement>(null);
  const openedFromNoticeRef = useRef(false);

  if (workId !== activeWorkId) {
    setActiveWorkId(workId);
    setSettingsOpen(false);
    setCategoriesOpen(false);
    setEditOpen(false);
    setMetadataOpen(false);
    setFileDetailsOpen(false);
    setDeleteOpen(false);
    setFileListResetKey((count) => count + 1);
  }

  const activeDetails =
    details ?? (removing && lastDetails?.work.id === workId ? lastDetails : null);

  const isLoading = workId !== undefined && details === undefined && activeDetails === null;
  const showSkeleton = useDelayedLoading(isLoading);

  const busy = actionBusy || removing;

  const activeFiles = activeDetails?.files;
  const currentWorkId = activeDetails?.work.id ?? null;

  const hasLoadedWork = !isLoading && !showSkeleton && activeDetails !== null;

  useLayoutEffect(() => {
    if (!hasLoadedWork) return;
    const page = pageRef.current;
    if (!page) return;
    if (typeof IntersectionObserver !== 'function') {
      page.dataset.workPage = 'scrolled';
      return;
    }

    page.dataset.workPage = 'top';
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry || !pageRef.current) return;
      pageRef.current.dataset.workPage = entry.isIntersecting ? 'top' : 'scrolled';
    });
    observer.observe(sentinel);
    return () => {
      observer.disconnect();
    };
  }, [currentWorkId, hasLoadedWork]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    currentWorkIdRef.current = currentWorkId;
  }, [currentWorkId]);

  const bumpFileListReset = useCallback((originWorkId: string): void => {
    if (mountedRef.current && currentWorkIdRef.current === originWorkId) {
      setFileListResetKey((count) => count + 1);
    }
  }, []);

  const runAction = useCallback(
    async (task: () => Promise<boolean>): Promise<boolean> => {
      if (actionBusyRef.current || removing) return false;
      actionBusyRef.current = true;
      setActionBusy(true);
      try {
        return await task();
      } finally {
        actionBusyRef.current = false;
        if (mountedRef.current) {
          setActionBusy(false);
        }
      }
    },
    [removing],
  );

  // A new synopsis takes the notice away, and with it the button that would get the focus back.
  const hasSynopsis = (activeDetails?.work.description?.trim().length ?? 0) > 0;
  useEffect(() => {
    if (!openedFromNoticeRef.current || metadataOpen || editOpen || !hasSynopsis) return;
    openedFromNoticeRef.current = false;
    if (document.activeElement === document.body) {
      synopsisRef.current?.focus({ preventScroll: true });
    }
  }, [metadataOpen, editOpen, hasSynopsis]);

  const handleOpenMetadata = useCallback((): void => {
    if (busy) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toast.show({
        key: 'metadata-offline',
        tone: 'info',
        message: METADATA_LABELS.offline,
      });
      return;
    }
    setMetadataOpen(true);
  }, [busy, toast]);

  const handleMarkRead = useCallback(
    async (fileIds: string[]): Promise<boolean> => {
      if (fileIds.length === 0 || currentWorkId === null) return false;
      return runAction(() =>
        markWorkFilesWithFeedback({ workId: currentWorkId, fileIds, markAsRead: true, toast }),
      );
    },
    [currentWorkId, runAction, toast],
  );

  const handleMarkUnread = useCallback(
    async (fileIds: string[]): Promise<boolean> => {
      if (fileIds.length === 0 || currentWorkId === null) return false;
      return runAction(() =>
        markWorkFilesWithFeedback({ workId: currentWorkId, fileIds, markAsRead: false, toast }),
      );
    },
    [currentWorkId, runAction, toast],
  );

  const handleDeleteFiles = useCallback(
    async (fileIds: string[]): Promise<boolean> => {
      if (fileIds.length === 0 || !activeFiles || currentWorkId === null) return false;
      const originWorkId = currentWorkId;
      if (coversAllActiveFiles(activeFiles, fileIds)) {
        if (actionBusyRef.current) return false;
        return runRemoval({
          toastKey: workDeleteFilesToastKey(originWorkId),
          errorMessage: FEEDBACK_LABELS.deleteFilesFailed,
          targetPath: ROUTES.library,
          toastMessage: WORK_LABELS.removed,
          action: () => workRepo.softDeleteFiles(fileIds),
        });
      }

      return runAction(() =>
        deleteWorkFilesWithFeedback({
          workId: originWorkId,
          fileIds,
          toast,
          onSuccess: () => bumpFileListReset(originWorkId),
        }),
      );
    },
    [activeFiles, bumpFileListReset, currentWorkId, runAction, runRemoval, toast],
  );

  const handleMoveFiles = useCallback(
    async (fileIds: string[], target: Work): Promise<boolean> => {
      if (fileIds.length === 0 || !activeFiles || currentWorkId === null) return false;
      const originWorkId = currentWorkId;
      const emptiesWork = target.id !== originWorkId && coversAllActiveFiles(activeFiles, fileIds);
      if (emptiesWork) {
        if (actionBusyRef.current) return false;
        return runRemoval({
          toastKey: workMoveFilesToastKey(originWorkId),
          errorMessage: FEEDBACK_LABELS.moveFilesFailed,
          targetPath: workPath(target.id),
          toastMessage: WORK_LABELS.filesMoved(target.title),
          action: () => workRepo.moveFilesToWork(fileIds, target.id),
        });
      }

      return runAction(() =>
        moveWorkFilesWithFeedback({
          workId: originWorkId,
          fileIds,
          target,
          toast,
          navigate,
          isStillOnWork: () => mountedRef.current && currentWorkIdRef.current === originWorkId,
          onSuccess: () => bumpFileListReset(originWorkId),
        }),
      );
    },
    [activeFiles, bumpFileListReset, currentWorkId, navigate, runAction, runRemoval, toast],
  );

  const handleSplitFiles = useCallback(
    async (fileIds: string[]): Promise<boolean> => {
      if (fileIds.length === 0 || currentWorkId === null) return false;
      const originWorkId = currentWorkId;
      return runAction(() =>
        splitWorkFilesWithFeedback({
          workId: originWorkId,
          fileIds,
          toast,
          navigate,
          onSuccess: () => bumpFileListReset(originWorkId),
        }),
      );
    },
    [bumpFileListReset, currentWorkId, navigate, runAction, toast],
  );

  const handleConfirmDeleteWork = useCallback(async (): Promise<void> => {
    if (currentWorkId === null || actionBusyRef.current) return;
    await runRemoval({
      toastKey: workDeleteToastKey(currentWorkId),
      errorMessage: FEEDBACK_LABELS.deleteWorkFailed,
      targetPath: ROUTES.library,
      toastMessage: WORK_LABELS.removed,
      action: () => workRepo.softDeleteWork(currentWorkId),
    });
  }, [currentWorkId, runRemoval]);

  const settingsSections = useMemo<ReaderSettingsSection[]>(() => {
    if (!activeFiles) return [];
    const sections: ReaderSettingsSection[] = [];
    if (activeFiles.some((file) => file.format === 'cbz')) sections.push('visual');
    if (activeFiles.some((file) => file.format === 'epub')) sections.push('text');
    return sections;
  }, [activeFiles]);

  const readerSettingsValue = useMemo<ReaderSettingsValues>(() => {
    const stored = activeDetails?.readerSettings;
    if (stored) {
      return { visual: stored.visual, text: stored.text };
    }
    return {
      visual: { ...DEFAULT_READER_SETTINGS.visual },
      text: { ...DEFAULT_READER_SETTINGS.text },
    };
  }, [activeDetails?.readerSettings]);

  const activeProgress = activeDetails?.progress;
  const currentFileId = useMemo(() => {
    if (!activeFiles || !activeProgress) return undefined;
    const progressByFileId = new Map(activeProgress.map((entry) => [entry.workFileId, entry]));
    return resolveCurrentWorkFile(activeFiles, progressByFileId)?.file.id;
  }, [activeFiles, activeProgress]);

  if (isLoading || showSkeleton) {
    if (showSkeleton) {
      return <WorkSkeleton />;
    }

    return (
      <section className={styles.page} aria-busy="true">
        <h1 className="visually-hidden">Obra</h1>
      </section>
    );
  }

  if (activeDetails === null) {
    return (
      <section className={styles.page}>
        <h1 className="visually-hidden">Obra</h1>
        <div className={styles.notFound}>
          <EmptyState
            icon={<IconBook size={28} />}
            title={WORK_LABELS.notFound}
            action={
              <Button variant="primary" onClick={() => void navigate(ROUTES.library)}>
                {BACK_TO_LIBRARY}
              </Button>
            }
          />
        </div>
      </section>
    );
  }

  const { work, files, progress, categories, categoryIds } = activeDetails;
  const canSearchMetadata = work.kind === 'manga' || work.kind === 'comic';
  const SettingsModal = settingsForm === 'sheet' ? Sheet : Dialog;

  return (
    <article ref={pageRef} className={styles.page}>
      <div ref={sentinelRef} className={styles.barSentinel} aria-hidden="true" />
      <div className={styles.topRow}>
        <Link to={ROUTES.library} className={styles.backLink}>
          <IconChevronLeft size={18} />
          <span>{WORK_LABELS.back}</span>
        </Link>
      </div>

      <div className={styles.columns}>
        <div className={styles.mainColumn}>
          <WorkHero
            work={work}
            files={files}
            progress={progress}
            hasReaderSettings={settingsSections.length > 0}
            busy={busy}
            onOpenSettings={() => {
              if (!busy) {
                setSettingsForm(readSettingsModalForm());
                setSettingsOpen(true);
              }
            }}
            onOpenCategories={() => {
              if (!busy) setCategoriesOpen(true);
            }}
            onOpenEdit={() => {
              if (!busy) setEditOpen(true);
            }}
            onOpenFileDetails={() => {
              if (!busy) setFileDetailsOpen(true);
            }}
            onOpenMetadata={canSearchMetadata ? handleOpenMetadata : undefined}
            onRequestDelete={() => {
              if (!busy) setDeleteOpen(true);
            }}
          />

          <SynopsisCard
            description={work.description}
            kind={work.kind}
            busy={busy}
            synopsisRef={synopsisRef}
            onSearchMetadata={
              canSearchMetadata
                ? () => {
                    openedFromNoticeRef.current = true;
                    handleOpenMetadata();
                  }
                : undefined
            }
            onFillByHand={() => {
              if (busy) return;
              openedFromNoticeRef.current = true;
              setEditOpen(true);
            }}
          />

          <FileList
            files={files}
            progress={progress}
            currentWorkId={work.id}
            busy={busy}
            resetKey={fileListResetKey}
            onMarkRead={handleMarkRead}
            onMarkUnread={handleMarkUnread}
            onMove={handleMoveFiles}
            onSplit={handleSplitFiles}
            onDelete={handleDeleteFiles}
          />
        </div>

        <aside className={styles.sideColumn}>
          <WorkDetailsCard
            work={work}
            files={files}
            progress={progress}
            busy={busy}
            onOpenMetadata={canSearchMetadata ? handleOpenMetadata : undefined}
          />
        </aside>
      </div>

      {settingsOpen && settingsSections.length > 0 ? (
        <SettingsModal
          open
          onClose={() => setSettingsOpen(false)}
          title={WORK_LABELS.settingsTitle}
        >
          <div className={settingsForm === 'sheet' ? hostStyles.sheet : hostStyles.dialog}>
            <ReaderSettingsForm
              workId={work.id}
              sections={settingsSections}
              value={readerSettingsValue}
              onDone={() => setSettingsOpen(false)}
            />
          </div>
        </SettingsModal>
      ) : null}

      <WorkCategoriesDialog
        open={categoriesOpen}
        onClose={() => setCategoriesOpen(false)}
        workId={work.id}
        workTitle={work.title}
        categories={categories}
        selectedIds={categoryIds}
      />

      <EditWorkDialog open={editOpen} work={work} onClose={() => setEditOpen(false)} />

      <MetadataDialog
        open={metadataOpen && canSearchMetadata}
        work={work}
        onClose={() => setMetadataOpen(false)}
        onFillByHand={() => {
          setMetadataOpen(false);
          setEditOpen(true);
        }}
      />

      <TechnicalDetailsDialog
        files={fileDetailsOpen ? files : []}
        initialFileId={currentFileId}
        onClose={() => setFileDetailsOpen(false)}
      />

      <ConfirmDeleteDialog
        open={deleteOpen}
        title={WORK_LABELS.deleteWork}
        message={CONFIRM_LABELS.deleteWork(work.title)}
        confirmLabel={CONFIRM_LABELS.confirm}
        busy={removing}
        onConfirm={() => void handleConfirmDeleteWork()}
        onClose={() => {
          if (!removing) setDeleteOpen(false);
        }}
      />
    </article>
  );
}

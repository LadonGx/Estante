import { useCallback, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useNavigate, useParams } from 'react-router';
import { DEFAULT_READER_SETTINGS, type Work, type WorkFile } from '@estante/shared';
import { ROUTES, workPath } from '../../app/routes';
import { BACK_TO_LIBRARY, CONFIRM_LABELS, WORK_LABELS } from '../../constants/labels';
import {
  progressRepo,
  useWorkDetails,
  workRepo,
  type ReaderSettingsValues,
  type WorkDetails,
} from '../../data/repos';
import { Button, Dialog, EmptyState, IconBook, useToast } from '../../ui';
import { WorkCategoriesDialog } from '../categories/work-categories-dialog';
import {
  ReaderSettingsForm,
  type ReaderSettingsSection,
} from '../reader/settings-panel/reader-settings-form';
import { ConfirmDeleteDialog } from './confirm-delete-dialog';
import { EditWorkDialog } from './edit-work-dialog';
import { FileList } from './file-list';
import { SynopsisCard } from './synopsis-card';
import { useWorkRemoval } from './use-work-removal';
import { WorkDetailsCard } from './work-details-card';
import { WorkHero } from './work-hero';
import styles from './work-page.module.css';

function coversAllActiveFiles(
  activeFiles: readonly WorkFile[],
  fileIds: readonly string[],
): boolean {
  if (activeFiles.length === 0) return false;
  const selected = new Set(fileIds);
  return activeFiles.every((file) => selected.has(file.id));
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
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const actionBusyRef = useRef(false);

  if (workId !== activeWorkId) {
    setActiveWorkId(workId);
    setSettingsOpen(false);
    setCategoriesOpen(false);
    setEditOpen(false);
    setDeleteOpen(false);
  }

  const activeDetails =
    details ?? (removing && lastDetails?.work.id === workId ? lastDetails : null);

  const busy = actionBusy || removing;

  const activeFiles = activeDetails?.files;
  const currentWorkId = activeDetails?.work.id ?? null;

  const runAction = useCallback(
    async (task: () => Promise<void>): Promise<void> => {
      if (actionBusyRef.current || removing) return;
      actionBusyRef.current = true;
      setActionBusy(true);
      try {
        await task();
      } catch {
        toast.show({ message: WORK_LABELS.actionFailed });
      } finally {
        actionBusyRef.current = false;
        setActionBusy(false);
      }
    },
    [removing, toast],
  );

  const handleMarkRead = useCallback(
    async (fileIds: string[]): Promise<void> => {
      if (fileIds.length === 0) return;
      await runAction(async () => {
        await progressRepo.markRead(fileIds);
      });
    },
    [runAction],
  );

  const handleMarkUnread = useCallback(
    async (fileIds: string[]): Promise<void> => {
      if (fileIds.length === 0) return;
      await runAction(async () => {
        await progressRepo.markUnread(fileIds);
      });
    },
    [runAction],
  );

  const handleDeleteFiles = useCallback(
    async (fileIds: string[]): Promise<void> => {
      if (fileIds.length === 0 || !activeFiles) return;
      if (coversAllActiveFiles(activeFiles, fileIds)) {
        if (actionBusyRef.current) return;
        await runRemoval({
          targetPath: ROUTES.library,
          toastMessage: WORK_LABELS.removed,
          action: () => workRepo.softDeleteFiles(fileIds),
        });
        return;
      }

      await runAction(async () => {
        await workRepo.softDeleteFiles(fileIds);
      });
    },
    [activeFiles, runAction, runRemoval],
  );

  const handleMoveFiles = useCallback(
    async (fileIds: string[], target: Work): Promise<void> => {
      if (fileIds.length === 0 || !activeFiles || currentWorkId === null) return;
      const emptiesWork = target.id !== currentWorkId && coversAllActiveFiles(activeFiles, fileIds);
      if (emptiesWork) {
        if (actionBusyRef.current) return;
        await runRemoval({
          targetPath: workPath(target.id),
          toastMessage: WORK_LABELS.filesMoved(target.title),
          action: () => workRepo.moveFilesToWork(fileIds, target.id),
        });
        return;
      }

      await runAction(async () => {
        const result = await workRepo.moveFilesToWork(fileIds, target.id);
        if (result.emptiedWorkIds.includes(currentWorkId)) {
          await navigate(workPath(target.id), { replace: true });
          toast.show({ message: WORK_LABELS.filesMoved(target.title) });
          return;
        }
        toast.show({
          message: WORK_LABELS.filesMoved(target.title),
          action: {
            label: WORK_LABELS.open,
            onClick: () => {
              void navigate(workPath(target.id));
            },
          },
        });
      });
    },
    [activeFiles, currentWorkId, navigate, runAction, runRemoval, toast],
  );

  const handleSplitFiles = useCallback(
    async (fileIds: string[]): Promise<void> => {
      if (fileIds.length === 0) return;
      await runAction(async () => {
        const { newWork } = await workRepo.splitFilesToNewWork(fileIds);
        toast.show({
          message: WORK_LABELS.newWorkCreated,
          action: {
            label: WORK_LABELS.open,
            onClick: () => {
              void navigate(workPath(newWork.id));
            },
          },
        });
      });
    },
    [navigate, runAction, toast],
  );

  const handleConfirmDeleteWork = useCallback(async (): Promise<void> => {
    if (currentWorkId === null || actionBusyRef.current) return;
    const succeeded = await runRemoval({
      targetPath: ROUTES.library,
      toastMessage: WORK_LABELS.removed,
      action: () => workRepo.softDeleteWork(currentWorkId),
    });
    if (!succeeded) {
      setDeleteOpen(false);
    }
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

  if (workId !== undefined && details === undefined && activeDetails === null) {
    return (
      <section className={styles.page}>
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
  const hasDescription = (work.description?.trim().length ?? 0) > 0;

  return (
    <article className={styles.page}>
      <WorkHero
        work={work}
        files={files}
        progress={progress}
        hasReaderSettings={settingsSections.length > 0}
        busy={busy}
        onOpenSettings={() => {
          if (!busy) setSettingsOpen(true);
        }}
        onOpenCategories={() => {
          if (!busy) setCategoriesOpen(true);
        }}
        onOpenEdit={() => {
          if (!busy) setEditOpen(true);
        }}
        onRequestDelete={() => {
          if (!busy) setDeleteOpen(true);
        }}
      />

      <div className={styles.columns}>
        <div className={styles.mainColumn}>
          {hasDescription ? <SynopsisCard description={work.description} /> : null}

          <FileList
            files={files}
            progress={progress}
            currentWorkId={work.id}
            busy={busy}
            onMarkRead={handleMarkRead}
            onMarkUnread={handleMarkUnread}
            onMove={handleMoveFiles}
            onSplit={handleSplitFiles}
            onDelete={handleDeleteFiles}
          />
        </div>

        <aside className={styles.sideColumn}>
          <WorkDetailsCard work={work} files={files} />
        </aside>
      </div>

      <Dialog
        open={settingsOpen && settingsSections.length > 0}
        onClose={() => setSettingsOpen(false)}
        title={WORK_LABELS.settingsTitle}
        footer={
          <Button variant="primary" onClick={() => setSettingsOpen(false)}>
            {WORK_LABELS.done}
          </Button>
        }
      >
        <ReaderSettingsForm
          workId={work.id}
          kind={work.kind}
          sections={settingsSections}
          value={readerSettingsValue}
        />
      </Dialog>

      <WorkCategoriesDialog
        open={categoriesOpen}
        onClose={() => setCategoriesOpen(false)}
        workId={work.id}
        workTitle={work.title}
        categories={categories}
        selectedIds={categoryIds}
      />

      <EditWorkDialog open={editOpen} work={work} onClose={() => setEditOpen(false)} />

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

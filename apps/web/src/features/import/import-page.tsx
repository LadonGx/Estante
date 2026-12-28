import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import { Link } from 'react-router';
import { DEFAULT_APP_SETTINGS } from '@estante/shared';
import { useComicKindOverride } from '../../app/file-drop';
import { ROUTES, workPath } from '../../app/routes';
import { DESKTOP_QUERY, useMediaQuery } from '../../app/use-media-query';
import { IMPORT_LABELS, NAV_LABELS } from '../../constants/labels';
import { useAppSettings } from '../../data/repos';
import { Button, Dialog, IconAlert, IconImport, ProgressBar } from '../../ui';
import { WorkCover } from '../covers/work-cover';
import { formatSize } from '../work/format-size';
import { ComicKindPicker, type ComicKind } from './comic-kind-picker';
import { getImportQueue, type ImportQueue, type ImportQueueItem } from './import-queue';
import type { ImportState } from './messages';
import styles from './import-page.module.css';

export interface ImportPageProps {
  queue?: ImportQueue;
}

interface PauseDialogStore {
  shown: boolean;
  dismissed: boolean;
  open: boolean;
  owner: symbol | null;
  listeners: Set<() => void>;
  resetUnsubscribe: (() => void) | null;
}

interface PendingRemoveFocus {
  removedId: string;
  index: number;
}

/**
 * Remembers per queue whether the no-space dialog already opened for the current pause, so
 * leaving `/importar` and returning during the same pause does not open it again. A one-shot
 * queue subscription resets the store as soon as the queue leaves `'paused'`, even while this
 * page is unmounted.
 */
const pauseDialogStores = new WeakMap<ImportQueue, PauseDialogStore>();

function getPauseStore(queue: ImportQueue): PauseDialogStore {
  let store = pauseDialogStores.get(queue);
  if (!store) {
    store = {
      shown: false,
      dismissed: false,
      open: false,
      owner: null,
      listeners: new Set(),
      resetUnsubscribe: null,
    };
    pauseDialogStores.set(queue, store);
  }
  return store;
}

function notifyPauseStore(store: PauseDialogStore): void {
  for (const listener of [...store.listeners]) {
    listener();
  }
}

function ensureUnpauseReset(queue: ImportQueue, store: PauseDialogStore): void {
  if (store.resetUnsubscribe !== null) return;
  store.resetUnsubscribe = queue.subscribe(() => {
    if (queue.getStatus().state !== 'paused') {
      store.shown = false;
      store.dismissed = false;
      store.open = false;
      store.owner = null;
      const unsub = store.resetUnsubscribe;
      store.resetUnsubscribe = null;
      unsub?.();
      notifyPauseStore(store);
    }
  });
}

function syncPauseDialogOnPage(queue: ImportQueue, mountToken: symbol): void {
  const store = getPauseStore(queue);
  if (queue.getStatus().state !== 'paused') {
    if (store.open) {
      store.open = false;
      notifyPauseStore(store);
    }
    return;
  }
  if (!store.shown) {
    store.shown = true;
    store.dismissed = false;
    store.owner = mountToken;
    store.open = true;
    ensureUnpauseReset(queue, store);
    notifyPauseStore(store);
  } else if (store.owner === mountToken && !store.dismissed && !store.open) {
    store.open = true;
    notifyPauseStore(store);
  }
}

function dismissPauseDialog(queue: ImportQueue): void {
  const store = getPauseStore(queue);
  if (!store.open && store.dismissed) return;
  store.dismissed = true;
  store.open = false;
  notifyPauseStore(store);
}

function isWorkingState(state: ImportState): boolean {
  return (
    state === 'reading' || state === 'converting' || state === 'extracting' || state === 'saving'
  );
}

function describeItemStatus(item: ImportQueueItem): string {
  switch (item.state) {
    case 'done':
      return item.outcome ? IMPORT_LABELS.outcomes[item.outcome] : IMPORT_LABELS.states.done;
    case 'duplicate':
      return item.outcome ? IMPORT_LABELS.outcomes[item.outcome] : IMPORT_LABELS.outcomes.duplicate;
    case 'error':
      return item.message && item.message.trim().length > 0
        ? item.message
        : IMPORT_LABELS.states.error;
    case 'paused':
      return IMPORT_LABELS.states.paused;
    case 'queued':
    case 'reading':
    case 'converting':
    case 'extracting':
    case 'saving':
      return IMPORT_LABELS.states[item.state];
  }
}

function focusFirstControl(container: HTMLElement | null): boolean {
  const control = container?.querySelector<HTMLElement>('button, a[href]');
  if (!control) return false;
  control.focus();
  return true;
}

interface QueueItemRowProps {
  item: ImportQueueItem;
  onRemove: (itemId: string) => void;
  registerAction: (itemId: string, node: HTMLElement | null) => void;
}

const QueueItemRow = memo(function QueueItemRow({
  item,
  onRemove,
  registerAction,
}: QueueItemRowProps): ReactElement {
  const statusText = describeItemStatus(item);
  const working = isWorkingState(item.state);
  const hasPercent = working && typeof item.percent === 'number' && Number.isFinite(item.percent);
  const clampedPercent = hasPercent ? Math.min(100, Math.max(0, Math.round(item.percent ?? 0))) : 0;
  const isDanger = item.state === 'error' || item.state === 'paused';
  const showViewWork =
    (item.state === 'done' || item.state === 'duplicate') &&
    typeof item.workId === 'string' &&
    item.workId.length > 0;
  const showRemove = item.state === 'error' || item.state === 'paused';
  const hasAction = showViewWork || showRemove;
  const showAlertCover = isDanger && !item.coverKey;

  const setActionRef = useCallback(
    (node: HTMLElement | null) => {
      registerAction(item.id, node);
    },
    [item.id, registerAction],
  );

  const handleRemoveClick = useCallback(() => {
    onRemove(item.id);
  }, [item.id, onRemove]);

  return (
    <li className={`${styles.queueItem} ${hasAction ? '' : styles.queueItemNoAction}`}>
      <div className={styles.itemCover}>
        {showAlertCover ? (
          <div className={styles.alertCover} aria-hidden="true">
            <IconAlert size={20} />
          </div>
        ) : (
          <WorkCover
            coverKey={item.coverKey ?? null}
            title={item.displayName}
            size="sm"
            className={styles.coverFrame}
          />
        )}
      </div>

      <div className={styles.itemBody}>
        <p className={styles.itemName}>{item.displayName}</p>
        <div className={styles.statusRow}>
          <p className={`${styles.itemStatus} ${isDanger ? styles.itemStatusDanger : ''}`}>
            {statusText}
          </p>
          {hasPercent ? (
            <span className={styles.percentText}>{IMPORT_LABELS.percent(clampedPercent)}</span>
          ) : null}
        </div>

        {working ? (
          hasPercent ? (
            <ProgressBar
              value={clampedPercent / 100}
              label={IMPORT_LABELS.progressOf(item.displayName)}
            />
          ) : (
            <div
              className={styles.indeterminateTrack}
              role="progressbar"
              aria-label={IMPORT_LABELS.progressOf(item.displayName)}
            >
              <div className={styles.indeterminateFill} />
            </div>
          )
        ) : null}
      </div>

      {hasAction ? (
        <div ref={setActionRef} className={styles.itemAction}>
          {showViewWork && item.workId ? (
            <Link
              to={workPath(item.workId)}
              className={styles.itemActionLink}
              aria-label={IMPORT_LABELS.viewWorkOf(item.displayName)}
            >
              {IMPORT_LABELS.viewWork}
            </Link>
          ) : null}
          {showRemove ? (
            <Button
              variant="secondary"
              className={styles.itemActionButton}
              aria-label={IMPORT_LABELS.removeItem(item.displayName)}
              onClick={handleRemoveClick}
            >
              {IMPORT_LABELS.remove}
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
});

export function ImportPage({ queue }: ImportPageProps = {}): ReactElement {
  const activeQueue = queue ?? getImportQueue();
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const settings = useAppSettings();

  const savedComicKind = settings?.defaultComicKind ?? DEFAULT_APP_SETTINGS.defaultComicKind;
  const organizeByFileName =
    settings?.organizeByFileName ?? DEFAULT_APP_SETTINGS.organizeByFileName;

  const [chosenKind, setChosenKind] = useState<ComicKind | null>(null);
  const [mountToken] = useState(() => Symbol('import-page'));
  const comicKind = chosenKind ?? savedComicKind;

  useComicKindOverride(chosenKind);

  const subscribe = useCallback(
    (listener: () => void) => activeQueue.subscribe(listener),
    [activeQueue],
  );
  const getSnapshot = useCallback(() => activeQueue.getSnapshot(), [activeQueue]);
  const getStatus = useCallback(() => activeQueue.getStatus(), [activeQueue]);

  const subscribePauseDialog = useCallback(
    (listener: () => void) => {
      const store = getPauseStore(activeQueue);
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    [activeQueue],
  );
  const getPauseDialogOpen = useCallback(() => getPauseStore(activeQueue).open, [activeQueue]);

  const items = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const status = useSyncExternalStore(subscribe, getStatus, getStatus);
  const noSpaceDialogOpen = useSyncExternalStore(
    subscribePauseDialog,
    getPauseDialogOpen,
    getPauseDialogOpen,
  );

  const isPaused = status.state === 'paused';
  const readyCount = items.filter((item) => item.state === 'done').length;

  const [announcement, setAnnouncement] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dropZoneRef = useRef<HTMLDivElement | null>(null);
  const queueActionsRef = useRef<HTMLDivElement | null>(null);
  const actionRefsRef = useRef(new Map<string, HTMLElement>());
  const pendingRemoveFocusRef = useRef<PendingRemoveFocus | null>(null);
  const dialogWasOpenRef = useRef(false);

  // Open the no-space dialog once per pause (on arrival or while on this page), and close it if
  // this page unmounts while keeping the pause marked as already shown.
  useEffect(() => {
    syncPauseDialogOnPage(activeQueue, mountToken);
    const unsub = activeQueue.subscribe(() => {
      syncPauseDialogOnPage(activeQueue, mountToken);
    });
    return () => {
      unsub();
      const store = getPauseStore(activeQueue);
      if (store.owner === mountToken) {
        store.open = false;
      }
    };
  }, [activeQueue, mountToken]);

  // If the dialog opened automatically with nothing focused before it, put focus on Continuar
  // after closing so keyboard users never land on document.body.
  useEffect(() => {
    if (noSpaceDialogOpen) {
      dialogWasOpenRef.current = true;
      return;
    }
    if (!dialogWasOpenRef.current) return;
    dialogWasOpenRef.current = false;
    if (isPaused && document.activeElement === document.body) {
      focusFirstControl(queueActionsRef.current);
    }
  }, [noSpaceDialogOpen, isPaused]);

  // Announce meaningful state changes only, never individual percent updates.
  useEffect(() => {
    let prevMap = new Map(activeQueue.getSnapshot().map((item) => [item.id, item.state]));
    let prevQueueState = activeQueue.getStatus().state;

    return activeQueue.subscribe(() => {
      const nextItems = activeQueue.getSnapshot();
      const nextQueueState = activeQueue.getStatus().state;
      const becamePaused = prevQueueState !== 'paused' && nextQueueState === 'paused';

      const stateChanges: string[] = [];
      const newlyQueued: ImportQueueItem[] = [];

      for (const item of nextItems) {
        const prevState = prevMap.get(item.id);
        if (prevState === item.state) continue;
        if (prevState === undefined && item.state === 'queued') {
          newlyQueued.push(item);
        } else {
          stateChanges.push(`${item.displayName}: ${describeItemStatus(item)}`);
        }
      }

      prevMap = new Map(nextItems.map((item) => [item.id, item.state]));
      prevQueueState = nextQueueState;

      const messages: string[] = [];
      if (becamePaused) {
        messages.push(IMPORT_LABELS.outOfSpace);
      }
      if (stateChanges.length > 0) {
        messages.push(...stateChanges);
      } else if (!becamePaused && newlyQueued.length === 1) {
        const only = newlyQueued[0]!;
        messages.push(`${only.displayName}: ${IMPORT_LABELS.states.queued}`);
      } else if (!becamePaused && newlyQueued.length > 1) {
        const doneCount = nextItems.filter((item) => item.state === 'done').length;
        messages.push(IMPORT_LABELS.readyCount(doneCount, nextItems.length));
      }

      if (messages.length > 0) {
        setAnnouncement(messages.join('. '));
      }
    });
  }, [activeQueue]);

  const registerAction = useCallback((itemId: string, node: HTMLElement | null): void => {
    if (node === null) {
      actionRefsRef.current.delete(itemId);
    } else {
      actionRefsRef.current.set(itemId, node);
    }
  }, []);

  // After removing an item, move focus to the nearest remaining item action, or to a queue/page
  // control so focus never drops to document.body.
  useLayoutEffect(() => {
    const pending = pendingRemoveFocusRef.current;
    if (pending === null) return;
    if (items.some((item) => item.id === pending.removedId)) return;
    pendingRemoveFocusRef.current = null;

    for (let i = pending.index; i < items.length; i += 1) {
      if (focusFirstControl(actionRefsRef.current.get(items[i]!.id) ?? null)) {
        return;
      }
    }
    for (let i = Math.min(pending.index - 1, items.length - 1); i >= 0; i -= 1) {
      if (focusFirstControl(actionRefsRef.current.get(items[i]!.id) ?? null)) {
        return;
      }
    }
    if (focusFirstControl(queueActionsRef.current)) {
      return;
    }
    focusFirstControl(dropZoneRef.current);
  }, [items]);

  const handleRemove = useCallback(
    (itemId: string): void => {
      const index = activeQueue.getSnapshot().findIndex((item) => item.id === itemId);
      if (index >= 0) {
        pendingRemoveFocusRef.current = { removedId: itemId, index };
      }
      activeQueue.remove(itemId);
    },
    [activeQueue],
  );

  function handleInputChange(event: ChangeEvent<HTMLInputElement>): void {
    const fileList = event.currentTarget.files;
    if (fileList && fileList.length > 0) {
      activeQueue.add(Array.from(fileList), comicKind);
    }
    event.currentTarget.value = '';
  }

  function handleResume(): void {
    activeQueue.resume();
  }

  function handleCloseNoSpaceDialog(): void {
    dismissPauseDialog(activeQueue);
  }

  const dropTitle = isDesktop ? IMPORT_LABELS.dropTitle : IMPORT_LABELS.pickTitle;
  const dropDescription = organizeByFileName
    ? `${IMPORT_LABELS.acceptedFormats} ${IMPORT_LABELS.namesFromFile}`
    : IMPORT_LABELS.acceptedFormats;

  const missingSize =
    status.missingBytes !== null && status.missingBytes > 0
      ? formatSize(status.missingBytes)
      : null;

  const showQueue = items.length > 0 || isPaused;

  return (
    <section className={styles.page}>
      <header className={styles.pageHeader}>
        <h1 className={styles.title}>{NAV_LABELS.import}</h1>
        <p className={styles.subtitle}>{IMPORT_LABELS.subtitle}</p>
      </header>

      <div className={styles.columns}>
        <div className={styles.dropColumn}>
          <div ref={dropZoneRef} className={styles.dropZone} data-testid="import-drop-area">
            <span className={styles.dropIcon} aria-hidden="true">
              <IconImport size={24} />
            </span>
            <h2 className={styles.dropTitle}>{dropTitle}</h2>
            <p className={styles.dropHint}>{dropDescription}</p>
            <Button
              variant="primary"
              className={styles.chooseButton}
              onClick={() => fileInputRef.current?.click()}
            >
              {IMPORT_LABELS.chooseFiles}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".cbz,.cbr,.epub,.pdf"
              onChange={handleInputChange}
              className={styles.fileInput}
              tabIndex={-1}
              aria-label={IMPORT_LABELS.fileInput}
            />
          </div>

          <div className={styles.pickerRow}>
            <ComicKindPicker value={comicKind} onChange={setChosenKind} />
          </div>
        </div>

        <div className={styles.queueColumn}>
          {showQueue ? (
            <>
              <div className={styles.queueHeader}>
                <div className={styles.queueMeta}>
                  <h2 className={styles.queueHeading}>{IMPORT_LABELS.queueTitle}</h2>
                  {isPaused ? (
                    <span className={styles.queuePaused}>{IMPORT_LABELS.outOfSpace}</span>
                  ) : (
                    <span className={styles.queueCount}>
                      {IMPORT_LABELS.readyCount(readyCount, items.length)}
                    </span>
                  )}
                </div>

                <div ref={queueActionsRef} className={styles.queueActions}>
                  {isPaused ? (
                    <Button
                      variant="primary"
                      className={styles.resumeButton}
                      onClick={handleResume}
                    >
                      {IMPORT_LABELS.resume}
                    </Button>
                  ) : null}
                  <Link
                    to={ROUTES.library}
                    className={isPaused ? styles.secondaryLink : styles.primaryLink}
                  >
                    {IMPORT_LABELS.goToLibrary}
                  </Link>
                </div>
              </div>

              {items.length > 0 ? (
                <ul className={styles.queueList}>
                  {items.map((item) => (
                    <QueueItemRow
                      key={item.id}
                      item={item}
                      onRemove={handleRemove}
                      registerAction={registerAction}
                    />
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <Dialog
        open={noSpaceDialogOpen}
        onClose={handleCloseNoSpaceDialog}
        title={IMPORT_LABELS.noSpaceDialog.title}
        footer={
          <>
            <Button
              variant="ghost"
              className={styles.dialogButton}
              onClick={handleCloseNoSpaceDialog}
            >
              {IMPORT_LABELS.noSpaceDialog.cancel}
            </Button>
            <Link
              to={`${ROUTES.settings}#armazenamento`}
              className={styles.primaryLink}
              onClick={handleCloseNoSpaceDialog}
            >
              {IMPORT_LABELS.noSpaceDialog.viewStorage}
            </Link>
          </>
        }
      >
        <p className={styles.dialogDescription}>
          {IMPORT_LABELS.noSpaceDialog.description(missingSize)}
        </p>
      </Dialog>
    </section>
  );
}

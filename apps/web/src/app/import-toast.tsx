import { useEffect, useRef, useSyncExternalStore } from 'react';
import { IMPORT_TOAST_LABELS } from '../constants/labels';
import {
  getImportQueue,
  type ImportQueue,
  type ImportQueueItem,
} from '../features/import/import-queue';
import type { ImportState } from '../features/import/messages';
import { useToast, type ToastOptions } from '../ui';
import { ROUTES } from './routes';

export const IMPORT_TOAST_KEY = 'import';

export interface ImportToastRouter {
  readonly state: { readonly location: { readonly pathname: string } };
  subscribe: (listener: () => void) => () => void;
  navigate: (to: string) => Promise<void> | void;
}

export interface ImportToastProps {
  router: ImportToastRouter;
  /** Defaults to `getImportQueue()`; tests inject a double. */
  queue?: ImportQueue;
}

function isTerminalState(state: ImportState): boolean {
  return state === 'done' || state === 'duplicate' || state === 'error';
}

function itemProgress(item: ImportQueueItem): number {
  switch (item.state) {
    case 'done':
    case 'duplicate':
    case 'error':
      return 1;
    case 'queued':
    case 'paused':
      return 0;
    case 'reading': {
      const percent =
        typeof item.percent === 'number' ? Math.min(100, Math.max(0, item.percent)) : 0;
      return (percent / 100) * 0.6;
    }
    case 'converting':
    case 'extracting':
      return 0.75;
    case 'saving':
      return 0.9;
  }
}

interface BatchCounts {
  done: number;
  duplicate: number;
  error: number;
  active: number;
}

/** A restored file is `done`. */
function countBatch(batch: readonly ImportQueueItem[]): BatchCounts {
  const counts: BatchCounts = { done: 0, duplicate: 0, error: 0, active: 0 };
  for (const item of batch) {
    if (item.state === 'done') counts.done += 1;
    else if (item.state === 'duplicate') counts.duplicate += 1;
    else if (item.state === 'error') counts.error += 1;
    else counts.active += 1;
  }
  return counts;
}

function buildSummaryToast(counts: BatchCounts, onViewQueue: () => void): ToastOptions {
  const { done, duplicate, error } = counts;
  const duplicates = duplicate > 0 ? IMPORT_TOAST_LABELS.duplicates(duplicate) : null;

  if (error > 0) {
    const failed = IMPORT_TOAST_LABELS.failed(error);
    const rest = [done > 0 ? failed : null, duplicates].filter((part) => part !== null);
    return {
      key: IMPORT_TOAST_KEY,
      tone: 'error',
      message: done > 0 ? IMPORT_TOAST_LABELS.done(done) : failed,
      ...(rest.length > 0 ? { description: rest.join(' · ') } : {}),
      action: { label: IMPORT_TOAST_LABELS.viewQueue, onClick: onViewQueue },
    };
  }

  if (done > 0) {
    return {
      key: IMPORT_TOAST_KEY,
      tone: 'success',
      message: IMPORT_TOAST_LABELS.done(done),
      ...(duplicates !== null ? { description: duplicates } : {}),
    };
  }

  return {
    key: IMPORT_TOAST_KEY,
    tone: 'info',
    message: IMPORT_TOAST_LABELS.duplicates(duplicate),
  };
}

/** What was in the queue when the progress toast was closed by hand. */
interface Dismissal {
  ids: ReadonlySet<string>;
  errors: ReadonlySet<string>;
}

function errorIds(items: readonly ImportQueueItem[]): string[] {
  return items.filter((item) => item.state === 'error').map((item) => item.id);
}

/**
 * Mounted once above the router layouts so import progress and summary toasts survive navigation
 * between the app shell and the reader. Hidden on the Importar screen.
 */
export function ImportToast({ router, queue }: ImportToastProps): null {
  const toast = useToast();
  const activeQueue = queue ?? getImportQueue();

  const items = useSyncExternalStore(
    activeQueue.subscribe,
    activeQueue.getSnapshot,
    activeQueue.getSnapshot,
  );
  const status = useSyncExternalStore(
    activeQueue.subscribe,
    activeQueue.getStatus,
    activeQueue.getStatus,
  );
  const pathname = useSyncExternalStore(
    router.subscribe,
    () => router.state.location.pathname,
    () => router.state.location.pathname,
  );
  const isOnImportPage = pathname === ROUTES.import || pathname === `${ROUTES.import}/`;
  const isPaused = status.state === 'paused';

  // Items already summed up, by id: `remove()` makes the list shorter. A queue that only held
  // finished items at mount does not surface a stale summary.
  const reportedRef = useRef<Set<string> | null>(null);
  reportedRef.current ??= new Set(
    items.every((item) => isTerminalState(item.state)) ? items.map((item) => item.id) : [],
  );
  const dismissedRef = useRef<Dismissal | null>(null);
  const pauseClosedRef = useRef(false);
  const shownRef = useRef<'progress' | 'paused' | null>(null);
  const programmaticDismissRef = useRef(false);
  const latestItemsRef = useRef(items);

  useEffect(() => {
    function dismissProgrammatically(): void {
      shownRef.current = null;
      programmaticDismissRef.current = true;
      try {
        toast.dismiss(IMPORT_TOAST_KEY);
      } finally {
        programmaticDismissRef.current = false;
      }
    }

    function openQueue(): void {
      void router.navigate(ROUTES.import);
    }

    latestItemsRef.current = items;
    const reported = reportedRef.current ?? new Set<string>();

    if (isPaused) {
      if (isOnImportPage) {
        dismissProgrammatically();
      } else if (!pauseClosedRef.current) {
        shownRef.current = 'paused';
        toast.show({
          key: IMPORT_TOAST_KEY,
          tone: 'error',
          message: IMPORT_TOAST_LABELS.noSpace,
          action: { label: IMPORT_TOAST_LABELS.viewQueue, onClick: openQueue },
          onClose: () => {
            if (!programmaticDismissRef.current) pauseClosedRef.current = true;
          },
        });
      }
      return;
    }
    pauseClosedRef.current = false;
    if (shownRef.current === 'paused') dismissProgrammatically();

    const batch = items.filter((item) => !reported.has(item.id));
    const counts = countBatch(batch);

    if (counts.active > 0) {
      if (isOnImportPage) {
        dismissProgrammatically();
        return;
      }

      const dismissed = dismissedRef.current;
      if (dismissed !== null) {
        const hasNewError = errorIds(batch).some((id) => !dismissed.errors.has(id));
        const hasNewFiles = items.some((item) => !dismissed.ids.has(item.id));
        if (!hasNewError && !hasNewFiles) {
          return;
        }
        dismissedRef.current = null;
      }

      const finishedCount = batch.length - counts.active;
      const current = Math.min(finishedCount + 1, batch.length);
      const totalProgress = batch.reduce((sum, item) => sum + itemProgress(item), 0);
      const progress = Math.min(1, Math.max(0, totalProgress / batch.length));
      const description =
        counts.error > 0
          ? IMPORT_TOAST_LABELS.failed(counts.error)
          : IMPORT_TOAST_LABELS.runningHint;

      shownRef.current = 'progress';
      toast.show({
        key: IMPORT_TOAST_KEY,
        tone: 'progress',
        message: IMPORT_TOAST_LABELS.running(current, batch.length),
        description,
        progress,
        action: {
          label: IMPORT_TOAST_LABELS.viewQueue,
          onClick: openQueue,
        },
        onClose: () => {
          if (programmaticDismissRef.current) return;
          const latest = latestItemsRef.current;
          dismissedRef.current = {
            ids: new Set(latest.map((item) => item.id)),
            errors: new Set(errorIds(latest)),
          };
        },
      });
      return;
    }

    dismissedRef.current = null;

    // Every item of the batch ended, by itself or because the rest was removed.
    if (batch.length > 0) {
      for (const item of batch) reported.add(item.id);
      if (isOnImportPage) {
        dismissProgrammatically();
        return;
      }
      shownRef.current = null;
      toast.show(buildSummaryToast(counts, openQueue));
      return;
    }

    // Nothing left to report: a progress toast has no work behind it, and entering the Importar
    // screen clears any visible summary too.
    if (isOnImportPage || shownRef.current !== null) {
      dismissProgrammatically();
    }
  }, [items, isPaused, isOnImportPage, router, toast]);

  return null;
}

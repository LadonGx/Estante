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
  return state === 'done' || state === 'duplicate' || state === 'error' || state === 'cancelled';
}

function itemProgress(item: ImportQueueItem): number {
  switch (item.state) {
    case 'done':
    case 'duplicate':
    case 'error':
    case 'cancelled':
      return 1;
    case 'queued':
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
  cancelled: number;
  active: number;
}

function countBatch(batch: readonly ImportQueueItem[]): BatchCounts {
  let done = 0;
  let duplicate = 0;
  let error = 0;
  let cancelled = 0;
  let active = 0;

  for (const item of batch) {
    switch (item.state) {
      case 'done':
        done += 1;
        break;
      case 'duplicate':
        duplicate += 1;
        break;
      case 'error':
        error += 1;
        break;
      case 'cancelled':
        cancelled += 1;
        break;
      default:
        active += 1;
        break;
    }
  }

  return { done, duplicate, error, cancelled, active };
}

function buildSummaryToast(counts: BatchCounts, onViewQueue: () => void): ToastOptions {
  const { done, duplicate, error, cancelled } = counts;
  const hasProblems = error > 0 || cancelled > 0;

  if (hasProblems) {
    const viewQueueAction = {
      label: IMPORT_TOAST_LABELS.viewQueue,
      onClick: onViewQueue,
    };

    if (done > 0) {
      const parts: string[] = [];
      if (error > 0) parts.push(IMPORT_TOAST_LABELS.failed(error));
      if (cancelled > 0) parts.push(IMPORT_TOAST_LABELS.cancelled(cancelled));
      if (duplicate > 0) parts.push(IMPORT_TOAST_LABELS.duplicates(duplicate));
      return {
        key: IMPORT_TOAST_KEY,
        tone: 'error',
        message: IMPORT_TOAST_LABELS.done(done),
        description: parts.join(' · '),
        action: viewQueueAction,
      };
    }

    if (error > 0) {
      const parts: string[] = [];
      if (cancelled > 0) parts.push(IMPORT_TOAST_LABELS.cancelled(cancelled));
      if (duplicate > 0) parts.push(IMPORT_TOAST_LABELS.duplicates(duplicate));
      return {
        key: IMPORT_TOAST_KEY,
        tone: 'error',
        message: IMPORT_TOAST_LABELS.failed(error),
        ...(parts.length > 0 ? { description: parts.join(' · ') } : {}),
        action: viewQueueAction,
      };
    }

    return {
      key: IMPORT_TOAST_KEY,
      tone: 'error',
      message: IMPORT_TOAST_LABELS.cancelled(cancelled),
      ...(duplicate > 0 ? { description: IMPORT_TOAST_LABELS.duplicates(duplicate) } : {}),
      action: viewQueueAction,
    };
  }

  if (done > 0) {
    return {
      key: IMPORT_TOAST_KEY,
      tone: 'success',
      message: IMPORT_TOAST_LABELS.done(done),
      ...(duplicate > 0 ? { description: IMPORT_TOAST_LABELS.duplicates(duplicate) } : {}),
    };
  }

  return {
    key: IMPORT_TOAST_KEY,
    tone: 'info',
    message: IMPORT_TOAST_LABELS.duplicates(duplicate),
  };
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
  const pathname = useSyncExternalStore(
    router.subscribe,
    () => router.state.location.pathname,
    () => router.state.location.pathname,
  );
  const isOnImportPage = pathname === ROUTES.import || pathname === `${ROUTES.import}/`;

  // If the queue already held only finished items at mount, do not surface a stale summary.
  const initialAllTerminal = items.length > 0 && items.every((item) => isTerminalState(item.state));
  const batchStartRef = useRef(initialAllTerminal ? items.length : 0);
  const reportedEndRef = useRef(initialAllTerminal ? items.length : 0);
  const batchWasActiveRef = useRef(false);
  const dismissedAtLengthRef = useRef<number | null>(null);
  const dismissedErrorCountRef = useRef(0);
  const programmaticDismissRef = useRef(false);
  const latestLengthRef = useRef(items.length);
  const latestErrorCountRef = useRef(0);

  useEffect(() => {
    function dismissProgrammatically(): void {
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

    // Queue reset (e.g. test double swapped or cleared).
    if (items.length < reportedEndRef.current || items.length < batchStartRef.current) {
      batchStartRef.current = 0;
      reportedEndRef.current = 0;
      batchWasActiveRef.current = false;
      dismissedAtLengthRef.current = null;
      dismissedErrorCountRef.current = 0;
    }

    // New files added after the previous batch became empty start a fresh batch.
    if (!batchWasActiveRef.current && items.length > reportedEndRef.current) {
      batchStartRef.current = reportedEndRef.current;
      dismissedAtLengthRef.current = null;
      dismissedErrorCountRef.current = 0;
    }

    const batch = items.slice(batchStartRef.current);
    const counts = countBatch(batch);
    latestLengthRef.current = items.length;
    latestErrorCountRef.current = counts.error;

    if (batch.length === 0) {
      return;
    }

    if (counts.active > 0) {
      batchWasActiveRef.current = true;

      if (isOnImportPage) {
        dismissProgrammatically();
        return;
      }

      if (dismissedAtLengthRef.current !== null) {
        const hasNewError = counts.error > dismissedErrorCountRef.current;
        const hasNewFiles = items.length > dismissedAtLengthRef.current;
        if (!hasNewError && !hasNewFiles) {
          return;
        }
        dismissedAtLengthRef.current = null;
      }

      const finishedCount = batch.length - counts.active;
      const current = Math.min(finishedCount + 1, batch.length);
      const totalProgress = batch.reduce((sum, item) => sum + itemProgress(item), 0);
      const progress = Math.min(1, Math.max(0, totalProgress / batch.length));
      const description =
        counts.error > 0
          ? IMPORT_TOAST_LABELS.failed(counts.error)
          : IMPORT_TOAST_LABELS.runningHint;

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
          dismissedAtLengthRef.current = latestLengthRef.current;
          dismissedErrorCountRef.current = latestErrorCountRef.current;
        },
      });
      return;
    }

    // All items in the batch reached a terminal state.
    if (items.length > reportedEndRef.current) {
      batchWasActiveRef.current = false;
      reportedEndRef.current = items.length;
      dismissedAtLengthRef.current = null;
      dismissedErrorCountRef.current = 0;

      if (isOnImportPage) {
        dismissProgrammatically();
        return;
      }

      toast.show(buildSummaryToast(counts, openQueue));
      return;
    }

    // Entering the Importar screen clears any visible summary toast too.
    if (isOnImportPage) {
      dismissProgrammatically();
    }
  }, [items, isOnImportPage, router, toast]);

  return null;
}

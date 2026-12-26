/** State and timers of the toasts, kept outside React so `show` and `dismiss` never change. */

export type ToastTone = 'success' | 'error' | 'info' | 'progress';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  message: string;
  description?: string;
  /** Default `info`. */
  tone?: ToastTone;
  action?: ToastAction;
  /** Overrides the default of the tone; 0 means no timer. */
  durationMs?: number;
  /** The same key updates the toast in place. */
  key?: string;
  /** 0..1, tone `progress`. */
  progress?: number;
  /** Runs once, when the toast leaves without its action being used. */
  onClose?: () => void;
}

export interface ToastItem extends ToastOptions {
  id: number;
  tone: ToastTone;
  durationMs: number;
  /** What a progress toast announces: its first text, unchanged while the work runs. */
  announcement: string;
}

export interface ToastSnapshot {
  items: readonly ToastItem[];
  /** Id the next new toast takes: its live region is already mounted, empty. */
  nextId: number;
}

export type ToastPauseReason = 'hovered' | 'focused';

export interface ToastStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ToastSnapshot;
  show: (options: ToastOptions) => void;
  dismiss: (key: string) => void;
  /** Close button. */
  close: (id: number) => void;
  runAction: (id: number) => void;
  setPaused: (id: number, reason: ToastPauseReason, paused: boolean) => void;
  releasePauses: () => void;
  /** Runs the timers until the returned function is called. */
  start: () => () => void;
}

interface ToastClock {
  remaining: number;
  startedAt: number;
  handle: number | null;
  hovered: boolean;
  focused: boolean;
}

const MAX_TIMED_TOASTS = 3;
const DEFAULT_DURATION_MS = 5000;
const UNDOABLE_DURATION_MS = 8000;

function defaultDuration(tone: ToastTone, action: ToastAction | undefined): number {
  switch (tone) {
    case 'error':
    case 'progress':
      return 0;
    case 'success':
      return action === undefined ? DEFAULT_DURATION_MS : UNDOABLE_DURATION_MS;
    case 'info':
      return DEFAULT_DURATION_MS;
  }
}

/** Errors and progress never count: they are not removed to make room. */
function countsForLimit(item: ToastItem): boolean {
  return item.durationMs > 0 && item.tone !== 'error' && item.tone !== 'progress';
}

function buildAnnouncement({ message, description }: ToastOptions): string {
  const parts = [message, description].filter((part): part is string => Boolean(part));
  return `${parts.map((part) => part.replace(/[\s.!?…]+$/u, '')).join('. ')}.`;
}

export function createToastStore(): ToastStore {
  let snapshot: ToastSnapshot = { items: [], nextId: 1 };
  let running = false;
  const clocks = new Map<number, ToastClock>();
  const listeners = new Set<() => void>();

  function commit(items: readonly ToastItem[], nextId = snapshot.nextId): void {
    snapshot = { items, nextId };
    for (const listener of listeners) listener();
  }

  function find(id: number): ToastItem | undefined {
    return snapshot.items.find((item) => item.id === id);
  }

  function stopClock(clock: ToastClock): void {
    if (clock.handle === null) return;
    window.clearTimeout(clock.handle);
    clock.handle = null;
    clock.remaining = Math.max(0, clock.remaining - (Date.now() - clock.startedAt));
  }

  /** Starts or stops the timer of one toast according to every pause reason. */
  function sync(id: number): void {
    const item = find(id);
    const clock = clocks.get(id);
    if (item === undefined || clock === undefined) return;

    const shouldRun =
      running && item.durationMs > 0 && !clock.hovered && !clock.focused && !document.hidden;

    if (!shouldRun) {
      stopClock(clock);
    } else if (clock.handle === null) {
      clock.startedAt = Date.now();
      clock.handle = window.setTimeout(() => remove(id), clock.remaining);
    }
  }

  function syncAll(): void {
    for (const id of clocks.keys()) sync(id);
  }

  function discardClock(id: number): void {
    const clock = clocks.get(id);
    if (clock === undefined) return;
    stopClock(clock);
    clocks.delete(id);
  }

  function take(id: number): ToastItem | undefined {
    const item = find(id);
    if (item === undefined) return undefined;
    discardClock(id);
    commit(snapshot.items.filter((other) => other.id !== id));
    return item;
  }

  /** The toast leaves without its action: the only path that calls `onClose`. */
  function remove(id: number): void {
    take(id)?.onClose?.();
  }

  function show(options: ToastOptions): void {
    const tone = options.tone ?? 'info';
    const previous =
      options.key === undefined
        ? undefined
        : snapshot.items.find((item) => item.key === options.key);
    const id = previous?.id ?? snapshot.nextId;

    let announcement = '';
    if (tone === 'progress') {
      announcement =
        previous?.tone === 'progress' ? previous.announcement : buildAnnouncement(options);
    }

    const item: ToastItem = {
      ...options,
      id,
      tone,
      durationMs: options.durationMs ?? defaultDuration(tone, options.action),
      announcement,
    };

    const clock = clocks.get(id) ?? {
      remaining: 0,
      startedAt: 0,
      handle: null,
      hovered: false,
      focused: false,
    };
    stopClock(clock);
    clock.remaining = item.durationMs;
    clocks.set(id, clock);

    let items =
      previous === undefined
        ? [...snapshot.items, item]
        : snapshot.items.map((other) => (other.id === id ? item : other));

    // The toast just shown is never the one that makes room.
    const evicted: ToastItem[] = [];
    let excess = items.filter(countsForLimit).length - MAX_TIMED_TOASTS;
    for (const other of items) {
      if (excess <= 0) break;
      if (other.id !== id && countsForLimit(other)) {
        evicted.push(other);
        excess -= 1;
      }
    }
    items = items.filter((other) => !evicted.includes(other));
    for (const other of evicted) discardClock(other.id);

    commit(items, previous === undefined ? snapshot.nextId + 1 : snapshot.nextId);
    sync(id);
    for (const other of evicted) other.onClose?.();
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    show,
    dismiss(key) {
      const item = snapshot.items.find((other) => other.key === key);
      if (item !== undefined) remove(item.id);
    },
    close: remove,
    runAction(id) {
      // Removed first, so an action that shows the same key again gets a toast that survives.
      take(id)?.action?.onClick();
    },
    setPaused(id, reason, paused) {
      const clock = clocks.get(id);
      if (clock === undefined || clock[reason] === paused) return;
      clock[reason] = paused;
      sync(id);
    },
    releasePauses() {
      for (const clock of clocks.values()) {
        clock.hovered = false;
        clock.focused = false;
      }
      syncAll();
    },
    start() {
      running = true;
      document.addEventListener('visibilitychange', syncAll);
      syncAll();
      return () => {
        running = false;
        document.removeEventListener('visibilitychange', syncAll);
        syncAll();
      };
    },
  };
}

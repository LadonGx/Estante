/**
 * What happens when saving the reading position fails, shared by the three readers: one error toast
 * per opened file, a retry with the latest position, and no stale outcome undoing a newer one.
 *
 * The state lives outside React: the toast (and its retry) outlives the reader that showed it.
 */
import { FEEDBACK_LABELS } from '../../constants/labels';
import { nowIso } from '../../data/clock';
import { progressRepo, workFileRepo } from '../../data/repos';
import type { ToastContextValue } from '../../ui';
import { isQuotaError } from './quota-error';

/** Writes one captured position; rejects when it was not saved. */
export type ProgressWrite = () => Promise<void>;

interface Entry {
  /** The newest position the reader reported, written or still waiting for its debounce. */
  latest: ProgressWrite | null;
  /** Order of the writes: only a newer outcome may replace an older one. */
  issued: number;
  lastSaved: number;
  lastFailed: number;
  /** When the failed write being shown started: a row written later is not its own. */
  failedAt: string | null;
  /** When the last write of this file finished well. */
  savedAt: string | null;
  /** The person closed the toast: it stays away until a save works or the file is opened again. */
  closedByUser: boolean;
  dismissing: boolean;
}

const entries = new Map<string, Entry>();

function entryOf(workFileId: string): Entry {
  let entry = entries.get(workFileId);
  if (!entry) {
    entry = {
      latest: null,
      issued: 0,
      lastSaved: 0,
      lastFailed: 0,
      failedAt: null,
      savedAt: null,
      closedByUser: false,
      dismissing: false,
    };
    entries.set(workFileId, entry);
  }
  return entry;
}

const toastKey = (workFileId: string): string => `progress:${workFileId}`;

function dismiss(workFileId: string, entry: Entry, toast: ToastContextValue): void {
  // `dismiss` runs `onClose` too: that one is not a close by hand.
  entry.dismissing = true;
  toast.dismiss(toastKey(workFileId));
  entry.dismissing = false;
}

/** A new opening of the file: a toast closed during the previous one may show again. */
export function openProgress(workFileId: string): void {
  entryOf(workFileId).closedByUser = false;
}

/** The position to use on a retry, before its write is due. */
export function noteProgress(workFileId: string, write: ProgressWrite): void {
  entryOf(workFileId).latest = write;
}

/**
 * Nothing left to retry: the file was deleted, or another writer (another tab, a manual mark)
 * changed the row since the failed write started.
 */
async function isObsolete(workFileId: string, entry: Entry): Promise<boolean> {
  const { failedAt, savedAt } = entry;
  if (failedAt === null) return false;
  try {
    if ((await workFileRepo.get(workFileId)) === undefined) return true;
    const row = await progressRepo.getByWorkFileId(workFileId);
    // An older write of this reader may have finished after the failed one started.
    const own = savedAt !== null && savedAt > failedAt ? savedAt : failedAt;
    return row !== undefined && row.updatedAt > own;
  } catch {
    // Cannot tell: the write below reports its own failure.
    return false;
  }
}

async function retry(workFileId: string, toast: ToastContextValue): Promise<void> {
  const entry = entryOf(workFileId);
  if (await isObsolete(workFileId, entry)) return;
  // Read after the await: a page turned meanwhile is the one to write.
  if (entry.latest) saveProgress(workFileId, entry.latest, toast);
}

/**
 * Writes a position now. `onFailure` tells the caller that it is not saved, unless a newer write
 * already made that irrelevant.
 */
export function saveProgress(
  workFileId: string,
  write: ProgressWrite,
  toast: ToastContextValue,
  onFailure?: () => void,
): void {
  const entry = entryOf(workFileId);
  entry.latest = write;
  entry.issued += 1;
  const order = entry.issued;
  const startedAt = nowIso();

  void write().then(
    () => {
      entry.savedAt = nowIso();
      if (order < entry.lastSaved) return;
      entry.lastSaved = order;
      if (order < entry.lastFailed) return;
      entry.failedAt = null;
      entry.closedByUser = false;
      dismiss(workFileId, entry, toast);
    },
    (error: unknown) => {
      if (order < entry.lastSaved) return;
      onFailure?.();
      if (order < entry.lastFailed) return;
      entry.lastFailed = order;
      entry.failedAt = startedAt;
      if (entry.closedByUser) return;
      toast.show({
        key: toastKey(workFileId),
        tone: 'error',
        message: FEEDBACK_LABELS.progressFailed,
        description: isQuotaError(error) ? FEEDBACK_LABELS.noSpace : undefined,
        action: { label: FEEDBACK_LABELS.retry, onClick: () => void retry(workFileId, toast) },
        onClose: () => {
          if (!entry.dismissing) entry.closedByUser = true;
        },
      });
    },
  );
}

/**
 * The only way the screens write the reader settings of a work: the options panel, the mode button
 * and "Desfazer". The writes of a work run one at a time, in the order they were asked for, and only
 * touch the fields that changed.
 */
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import { FEEDBACK_LABELS, READER_OPTIONS_LABELS } from '../../../constants/labels';
import { readerSettingsRepo, type ReaderSettingsValues } from '../../../data/repos';
import type { ReaderSettingsPatch } from '../../../data/repos/reader-settings-repo';
import type { ToastContextValue } from '../../../ui';
import { isQuotaError } from '../quota-error';

export type { ReaderSettingsPatch };
export type ReaderSettingsSection = 'visual' | 'text';

interface FieldId {
  section: ReaderSettingsSection;
  name: string;
}

interface Field extends FieldId {
  value: unknown;
  /** Written by "Restaurar padrões": writing it offers "Desfazer". */
  restores?: boolean;
}

interface UndoField extends FieldId {
  before: unknown;
  restored: unknown;
}

interface Undoable {
  entries: readonly UndoField[];
  /** Set when an undo of these entries failed and the toast is its retry. */
  failure: { error: unknown } | null;
}

/** The fields of one write, or how to tell them from what is stored at that moment. */
type Change = (current: ReaderSettingsValues) => Field[];
type Source = Field[] | Change;

type Listener = (stored: ReaderSettingsValues) => void;

interface WorkState {
  queue: Promise<unknown>;
  /** Field → newest request that chose it, so an older failure does not speak for it. */
  chosen: Map<string, number>;
  /** What "Tentar de novo" writes. */
  failed: Map<string, Field>;
  /** A change that failed before the stored values could be read. */
  unread: Change | null;
  /** What the toast on screen can still give back, as "Desfazer" or as the retry of a failed one. */
  undoable: Undoable | null;
  listeners: Set<Listener>;
}

const works = new Map<string, WorkState>();
let requests = 0;

const failureKey = (workId: string): string => `reader-settings:${workId}`;
/** Shared by "Desfazer" and its failure, so that a later change closes either. */
const undoKey = (workId: string): string => `reader-settings-undo:${workId}`;
const fieldKey = ({ section, name }: FieldId): string => `${section}.${name}`;

function stateOf(workId: string): WorkState {
  let state = works.get(workId);
  if (!state) {
    state = {
      queue: Promise.resolve(),
      chosen: new Map(),
      failed: new Map(),
      unread: null,
      undoable: null,
      listeners: new Set(),
    };
    works.set(workId, state);
  }
  return state;
}

function fieldsOf(patch: ReaderSettingsPatch): Field[] {
  return (['visual', 'text'] as const).flatMap((section) =>
    Object.entries(patch[section] ?? {})
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => ({ section, name, value })),
  );
}

function patchOf(fields: readonly Field[]): ReaderSettingsPatch {
  const patch: Record<ReaderSettingsSection, Record<string, unknown>> = { visual: {}, text: {} };
  for (const field of fields) patch[field.section][field.name] = field.value;
  return patch as ReaderSettingsPatch;
}

function storedValue(values: ReaderSettingsValues, { section, name }: FieldId): unknown {
  return (values[section] as Record<string, unknown>)[name];
}

function choose(state: WorkState, fields: readonly Field[], request: number): void {
  for (const field of fields) {
    const key = fieldKey(field);
    state.chosen.set(key, Math.max(request, state.chosen.get(key) ?? 0));
  }
}

function enqueue(state: WorkState, task: () => Promise<boolean>): Promise<boolean> {
  const run = state.queue.then(task);
  state.queue = run.catch(() => undefined);
  return run;
}

/** After a write that worked: its fields have no failure left, and the screens learn the result. */
function settle(
  workId: string,
  state: WorkState,
  fields: readonly Field[],
  { before, after }: { before: ReaderSettingsValues; after: ReaderSettingsValues },
  toast: ToastContextValue,
): void {
  // A change that could not be read is told apart now: what this write did not choose stays failed.
  for (const field of state.unread?.(before) ?? []) {
    if (!state.failed.has(fieldKey(field))) state.failed.set(fieldKey(field), field);
  }
  state.unread = null;
  for (const field of fields) state.failed.delete(fieldKey(field));
  if (state.failed.size === 0) toast.dismiss(failureKey(workId));
  for (const listener of state.listeners) listener(after);
}

function showFailure(
  workId: string,
  state: WorkState,
  toast: ToastContextValue,
  error: unknown,
): void {
  toast.show({
    key: failureKey(workId),
    tone: 'error',
    message: FEEDBACK_LABELS.readerSettingsFailed,
    description: isQuotaError(error) ? FEEDBACK_LABELS.noSpace : undefined,
    // Read when the retry runs: a newer choice made meanwhile has replaced or removed its field.
    action: {
      label: FEEDBACK_LABELS.retry,
      onClick: () =>
        void write(
          workId,
          (current) => [...(state.unread?.(current) ?? []), ...state.failed.values()],
          toast,
        ),
    },
    // Closed by the person: they gave up on these.
    onClose: () => {
      state.failed.clear();
      state.unread = null;
    },
  });
}

function write(
  workId: string,
  source: Source,
  toast: ToastContextValue,
  /** Kept for the retry when the stored values cannot even be read. */
  keepIfUnread: Change | null = null,
): Promise<boolean> {
  const state = stateOf(workId);
  const request = ++requests;
  if (Array.isArray(source)) choose(state, source, request);

  return enqueue(state, async () => {
    let fields = Array.isArray(source) ? source : [];
    let read = false;
    // The undo of an earlier restore, when this write is a restore that takes its toast down.
    let earlier = null as Undoable | null;
    try {
      const written = await readerSettingsRepo.updateFields(workId, (current) => {
        read = true;
        fields = typeof source === 'function' ? source(current) : source;
        choose(state, fields, request);
        // Before the write: "Desfazer" must never take back what is being chosen now.
        const changes = fields.filter(
          (field) => !Object.is(storedValue(current, field), field.value),
        );
        if (changes.length > 0) {
          // Another restore carries the earlier one along; a choice drops it.
          earlier = changes.every((field) => field.restores) ? state.undoable : null;
          toast.dismiss(undoKey(workId));
        }
        return patchOf(fields);
      });
      settle(workId, state, fields, written, toast);
      const restored = fields.filter((field) => field.restores);
      if (restored.length > 0) {
        const entries = restored.map((field) => ({
          section: field.section,
          name: field.name,
          before: storedValue(written.before, field),
          restored: storedValue(written.after, field),
        }));
        confirmRestore(workId, withEarlier(entries, earlier?.entries ?? [], written.before), toast);
      }
      return true;
    } catch (error) {
      console.error('Could not save reader settings', error);
      // Nothing was written, so this restored nothing: the earlier way back is still good.
      if (earlier) offerUndo(workId, earlier.entries, toast, earlier.failure);
      const mine = fields.filter((field) => (state.chosen.get(fieldKey(field)) ?? 0) <= request);
      // A newer choice of the same fields is waiting its turn and speaks for them.
      if (fields.length > 0 && mine.length === 0) return true;
      for (const field of mine) state.failed.set(fieldKey(field), field);
      if (!read && keepIfUnread !== null) state.unread = keepIfUnread;
      showFailure(workId, state, toast, error);
      return false;
    }
  });
}

function undo(
  workId: string,
  entries: readonly UndoField[],
  toast: ToastContextValue,
): Promise<boolean> {
  const state = stateOf(workId);
  const request = ++requests;

  return enqueue(state, async () => {
    try {
      let back: Field[] = [];
      const written = await readerSettingsRepo.updateFields(workId, (current) => {
        // Only what still has the restored value: a choice made in another tab stays.
        back = entries
          .filter((entry) => Object.is(storedValue(current, entry), entry.restored))
          .map(({ section, name, before }) => ({ section, name, value: before }));
        choose(state, back, request);
        return patchOf(back);
      });
      settle(workId, state, back, written, toast);
      return true;
    } catch (error) {
      console.error('Could not undo restoring the reader settings', error);
      offerUndo(workId, entries, toast, { error });
      return false;
    }
  });
}

/** Shows "Desfazer", or the retry of one that failed, until it is used or the toast leaves. */
function offerUndo(
  workId: string,
  entries: readonly UndoField[],
  toast: ToastContextValue,
  failure: { error: unknown } | null = null,
): void {
  const state = stateOf(workId);
  const forget = (): void => {
    state.undoable = null;
  };
  state.undoable = { entries, failure };
  toast.show({
    key: undoKey(workId),
    tone: failure ? 'error' : 'success',
    message: failure ? FEEDBACK_LABELS.undoFailed : READER_OPTIONS_LABELS.restored,
    description: failure && isQuotaError(failure.error) ? FEEDBACK_LABELS.noSpace : undefined,
    action: {
      label: failure ? FEEDBACK_LABELS.retry : FEEDBACK_LABELS.undo,
      onClick: () => {
        forget();
        void undo(workId, entries, toast);
      },
    },
    onClose: forget,
  });
}

/**
 * One "Desfazer" for two restores. What the new one changed goes back to how it was right before
 * it; what only the earlier one changed, and was still restored by then, goes back to its original.
 */
function withEarlier(
  entries: UndoField[],
  earlier: readonly UndoField[],
  before: ReaderSettingsValues,
): UndoField[] {
  const merged = new Map(entries.map((entry) => [fieldKey(entry), entry]));
  for (const entry of earlier) {
    const mine = merged.get(fieldKey(entry));
    const changedNow = mine !== undefined && !Object.is(mine.before, mine.restored);
    if (!changedNow && Object.is(storedValue(before, entry), entry.restored)) {
      merged.set(fieldKey(entry), entry);
    }
  }
  return [...merged.values()];
}

/**
 * Says the defaults are back. A restore that changed nothing, as on a double click, has nothing of
 * its own to give back: it must leave the "Desfazer" of the one before as it was.
 */
function confirmRestore(workId: string, entries: UndoField[], toast: ToastContextValue): void {
  const { undoable } = stateOf(workId);
  if (entries.some((entry) => !Object.is(entry.before, entry.restored))) {
    offerUndo(workId, entries, toast);
  } else if (undoable === null) {
    toast.show({ key: undoKey(workId), tone: 'success', message: READER_OPTIONS_LABELS.restored });
  } else if (!undoable.failure) {
    offerUndo(workId, undoable.entries, toast);
  }
}

/**
 * Writes the changed fields. A function is evaluated on what is stored when its turn comes. Resolves
 * `false` when the write failed and the failure is now on screen, with its retry.
 */
export function saveReaderSettings(
  workId: string,
  change: ReaderSettingsPatch | ((current: ReaderSettingsValues) => ReaderSettingsPatch),
  toast: ToastContextValue,
): Promise<boolean> {
  if (typeof change !== 'function') return write(workId, fieldsOf(change), toast);
  const source = (current: ReaderSettingsValues) => fieldsOf(change(current));
  return write(workId, source, toast, source);
}

/** Writes the default of every field of the sections, and offers to take it back. */
export function restoreReaderSettings(
  workId: string,
  sections: readonly ReaderSettingsSection[],
  toast: ToastContextValue,
): Promise<boolean> {
  const defaults = sections.flatMap((section) =>
    Object.entries(DEFAULT_READER_SETTINGS[section]).map(([name, value]) => ({
      section,
      name,
      value: value as unknown,
      restores: true,
    })),
  );
  return write(workId, defaults, toast);
}

/** Calls `listener` with what is stored after each write of the work. */
export function subscribeReaderSettings(workId: string, listener: Listener): () => void {
  const { listeners } = stateOf(workId);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

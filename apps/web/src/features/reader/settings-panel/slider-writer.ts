/**
 * How the sliders of the reader options are saved. A moving slider must not write once per movement:
 * the panel's sliders together write at most once every 200 ms, one write at a time, and only the
 * newest value of each waits. Until the screens have the stored value, a draft covers for it.
 * The fields of both sections are kept side by side: none has the name of another.
 */
import type { ReaderSettingsValues } from '../../../data/repos';

type Visual = ReaderSettingsValues['visual'];
type Text = ReaderSettingsValues['text'];

export type VisualSliderField =
  'brightness' | 'stripWidth' | 'stripGap' | 'scrollStep' | 'autoScrollSpeed' | 'autoTurnSeconds';
export type TextSliderField = 'fontSize' | 'columnWidthCh';
export type SliderField = VisualSliderField | TextSliderField;

/** Values of slider fields, of either section. */
export type SliderDraft = Partial<Pick<Visual, VisualSliderField> & Pick<Text, TextSliderField>>;

const TEXT_SLIDER_FIELDS: readonly string[] = ['fontSize', 'columnWidthCh'];

/** The draft as each section takes it; `null` for the one with nothing in it. */
export function splitSliderDraft(draft: SliderDraft | null): {
  visual: Partial<Pick<Visual, VisualSliderField>> | null;
  text: Partial<Pick<Text, TextSliderField>> | null;
} {
  const entries = Object.entries(draft ?? {});
  const part = (text: boolean): SliderDraft | null => {
    const own = entries.filter(([field]) => TEXT_SLIDER_FIELDS.includes(field) === text);
    return own.length === 0 ? null : (Object.fromEntries(own) as SliderDraft);
  };
  return { visual: part(false), text: part(true) };
}

export const SLIDER_WRITE_GAP_MS = 200;

export interface SliderWriterHost {
  /** Resolves `false` when the write failed and the failure is on screen. Never rejects. */
  save(patch: SliderDraft): Promise<boolean>;
  /** What the pages show over the stored values; `null` when there is nothing to show. */
  onDraft(patch: SliderDraft | null): void;
}

export interface SliderWriter {
  /** Who writes and who shows the draft, as of the last render. Before any movement. */
  connect(host: SliderWriterHost): void;
  /** A movement of a slider. */
  move(field: SliderField, value: number): void;
  /** Writes what is waiting now, without the gap: the panel or the page is going away. */
  flushNow(): void;
  /**
   * "Restaurar padrões" was asked, and `restoring` is its write. Call `flushNow` before asking.
   * `defaults` has the fields of the sections restored; the others stay as they are.
   */
  reset(defaults: SliderDraft, restoring: Promise<boolean>): void;
  /** The stored values the screens have now. */
  observe(stored: SliderDraft): void;
  /** Something calls `observe` again. */
  attach(): void;
  /** Nothing will call `observe` anymore: the draft ends with the writes. */
  detach(): void;
  getDraft(): SliderDraft | null;
  subscribe(listener: () => void): () => void;
}

interface Drafted {
  value: number | null;
  /** Stored values an update of the screens may still bring, which are older than the draft. */
  older: Set<number | null | undefined>;
}

export function createSliderWriter(): SliderWriter {
  let host: SliderWriterHost | null = null;
  const waiting = new Map<SliderField, number>();
  const drafted = new Map<SliderField, Drafted>();
  /** Writes and restores on the way, by field. */
  const busy = new Map<SliderField, number>();
  const lastWritten = new Map<SliderField, number>();
  const listeners = new Set<() => void>();
  let stored: SliderDraft | null = null;
  let attached = true;
  let writing = 0;
  let lastStart = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame: number | null = null;
  let sent = false;
  let draft: SliderDraft | null = null;

  function setBusy(field: SliderField, delta: 1 | -1): void {
    busy.set(field, (busy.get(field) ?? 0) + delta);
  }

  const idle = (field: SliderField): boolean => !waiting.has(field) && !busy.get(field);

  function drop(field: SliderField): void {
    drafted.delete(field);
    lastWritten.delete(field);
  }

  /** Hands the draft to the pages: once per frame, with whatever is newest by then. */
  function give(): void {
    if (frame !== null || draft === null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (draft === null) return;
      sent = true;
      host?.onDraft(draft);
    });
  }

  /** Takes back what the pages have, at once, and whatever was about to be given. */
  function takeBack(): void {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    if (sent) host?.onDraft(null);
    sent = false;
  }

  function publish(): void {
    const next =
      drafted.size === 0
        ? null
        : (Object.fromEntries(
            [...drafted].map(([field, entry]) => [field, entry.value]),
          ) as SliderDraft);
    if (JSON.stringify(next) === JSON.stringify(draft)) return;
    draft = next;
    for (const listener of listeners) listener();

    // Once detached there is nobody to tell.
    if (!attached) return;
    if (next === null) takeBack();
    else give();
  }

  /** Lets go of the drafts that the stored values have replaced. */
  function settle(): void {
    for (const [field, entry] of drafted) {
      if (!idle(field)) continue;
      const now = stored?.[field];
      // Anything that is neither the draft nor older than it was chosen somewhere else.
      if (!attached || now === entry.value || !entry.older.has(now)) drop(field);
    }
    publish();
  }

  function write(field: SliderField, value: number): void {
    if (!host) return;
    waiting.delete(field);
    lastWritten.set(field, value);
    drafted.get(field)?.older.add(value);
    setBusy(field, 1);
    writing += 1;
    lastStart = Date.now();
    void host.save({ [field]: value }).then((saved) => {
      setBusy(field, -1);
      writing -= 1;
      if (!saved) {
        lastWritten.delete(field);
        if (idle(field)) drop(field);
      }
      pump();
      settle();
    });
  }

  /** Starts the next write when its turn has come. */
  function pump(): void {
    if (timer !== null || writing > 0) return;
    const next = waiting.entries().next().value;
    if (!next) return;
    const wait = lastStart + SLIDER_WRITE_GAP_MS - Date.now();
    if (wait > 0) {
      // Never longer than the gap, whatever happens to the clock of the device.
      timer = setTimeout(
        () => {
          timer = null;
          pump();
        },
        Math.min(wait, SLIDER_WRITE_GAP_MS),
      );
      return;
    }
    write(...next);
  }

  function flushNow(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    for (const [field, value] of [...waiting]) write(field, value);
  }

  return {
    connect(next) {
      host = next;
    },
    move(field, value) {
      const entry = drafted.get(field) ?? { value, older: new Set([stored?.[field]]) };
      entry.value = value;
      drafted.set(field, entry);
      if (lastWritten.get(field) === value) waiting.delete(field);
      else waiting.set(field, value);
      pump();
      settle();
    },
    flushNow,
    reset(defaults, restoring) {
      const fields = [...drafted.keys()].filter((field) => defaults[field] !== undefined);
      for (const field of fields) {
        const entry = drafted.get(field)!;
        entry.older.add(stored?.[field]);
        entry.value = defaults[field]!;
        lastWritten.delete(field);
        setBusy(field, 1);
      }
      publish();
      void restoring.then((restored) => {
        for (const field of fields) {
          setBusy(field, -1);
          if (!restored && idle(field)) drop(field);
        }
        settle();
      });
    },
    observe(next) {
      stored = next;
      settle();
    },
    attach() {
      attached = true;
      // A draft that `detach` took back is still on its way.
      give();
    },
    detach() {
      flushNow();
      // The last call to the pages: they must not keep a draft that nothing will end anymore.
      takeBack();
      attached = false;
      settle();
    },
    getDraft: () => draft,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

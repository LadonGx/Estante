// Shared contract of the visual reader (spec 07). Types only: the coordinator owns this file.

export type ReaderMode = 'single' | 'longStrip';
export type ReaderDirection = 'rtl' | 'ltr';
export type ReaderFit = 'screen' | 'width';

/** What an input (key, tap, swipe) asks the reader to do; `null` = leave it to the browser. */
export type ReaderAction =
  | 'next'
  | 'prev'
  | 'first'
  | 'last'
  | 'toggleHud'
  | 'files'
  | 'settings'
  | 'fullscreen'
  | 'shortcuts'
  | 'escape'
  | null;

export interface InputContext {
  mode: ReaderMode;
  direction: ReaderDirection;
}

/** The panel shown over the page; only one at a time. */
export type ReaderPanel = 'none' | 'files' | 'settings' | 'shortcuts';

export type CbzStatus = 'loading' | 'ready' | 'missing' | 'corrupt' | 'empty';

/**
 * The pages of an open `.cbz`, in the import's order (spec 04/07). Implemented by
 * `use-cbz-document.ts`; views only read pages through `usePageImage`.
 */
export interface PageSource {
  readonly total: number;
  /**
   * Bytes of page `pageIndex` (0-based). At most 3 extractions run at once across the source; the
   * others wait in a queue. Rejects with an `AbortError` `DOMException` when `signal` aborts first.
   */
  load(pageIndex: number, signal: AbortSignal): Promise<Blob>;
}

export interface CbzDocument {
  status: CbzStatus;
  /** Length of the page list; 0 until `ready`. */
  total: number;
  /** `null` until `ready`. */
  source: PageSource | null;
}

export interface PageImageState {
  /** Object URL of the page, `null` while loading, disabled or failed. */
  url: string | null;
  /** The page could not be extracted or decoded: show "Página não pôde ser exibida". */
  failed: boolean;
}

/** Imperative handle of `LongStripView` (jumps from the slider, Home/End and mode switches). */
export interface LongStripHandle {
  scrollToPage(pageIndex: number): void;
}

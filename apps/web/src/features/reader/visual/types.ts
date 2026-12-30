// Shared contract of the visual reader (specs 07 and 18). Types only: the coordinator owns this file.
import type { ReactNode, Ref } from 'react';
import type { ReaderSettings } from '@estante/shared';
import type { CropRect } from './page-size';

export type ReaderMode = ReaderSettings['visual']['mode'];
export type ReaderDirection = 'rtl' | 'ltr';
export type ReaderFit = ReaderSettings['visual']['fit'];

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
  | 'autoRead'
  | 'zoomIn'
  | 'zoomOut'
  /** Long strip only: one `Passo de rolagem`. */
  | 'scrollDown'
  | 'scrollUp'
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
  /** The page could not be extracted or decoded: show the failed-page card. */
  failed: boolean;
  /** Plain margins to cut, once found; `null` with `cropBorders` off, before that, or without any. */
  crop: CropRect | null;
}

/** What every view receives. Changing any of these is never reading. */
export interface PageViewOptions {
  fit: ReaderFit;
  /** `Esticar imagens pequenas`. */
  stretch: boolean;
  cropBorders: boolean;
  /** CSS filter of each image; `undefined` = none. */
  filter?: string;
  zoom: number;
  /** A gesture on the pages asks for another zoom. */
  onZoomChange(zoom: number): void;
  /** Width of the desktop drawer currently open (0 when closed); triggers synchronous re-anchoring. */
  drawerWidth?: number;
  /** Whether what is on screen is loaded (or failed) and is what was asked for. */
  onReadyChange?(ready: boolean): void;
}

export interface PagedViewProps extends PageViewOptions {
  source: PageSource;
  total: number;
  /** The saved page. */
  pageIndex: number;
  direction: ReaderDirection;
  swipeToTurn: boolean;
  onAction(action: Exclude<ReaderAction, null>): void;
}

export interface DoublePageViewProps extends PagedViewProps {
  /** `Deslocar página dupla`. */
  offset: boolean;
  /** Reading only: a turn or a jump whose spread is now on screen. The last spread is `total - 1`. */
  onPageChange(pageIndex: number): void;
  ref?: Ref<DoublePageHandle>;
}

export interface DoublePageHandle {
  /** `false` when there is nothing further that way. */
  turn(direction: 1 | -1): boolean;
  /** Bar, Home and End. */
  goTo(pageIndex: number): void;
}

export interface LongStripViewProps extends PageViewOptions {
  source: PageSource;
  total: number;
  initialPageIndex: number;
  /** % of the stage; `null` = automatic. */
  stripWidth: number | null;
  /** Space between pages, in px. */
  gap: number;
  /** `Passo de rolagem`, % of the height of the window. */
  scrollStep: number;
  /** Already `instant` with reduced motion. */
  scrollStyle: 'smooth' | 'instant';
  onPageChange(pageIndex: number): void;
  onToggleHud(): void;
  /** The person scrolled the page by hand; never for a scroll made by the code. */
  onUserScroll?(): void;
  endCard: ReactNode;
  ref?: Ref<LongStripHandle>;
}

/** Imperative handle of `LongStripView`. */
export interface LongStripHandle {
  /** Jump: bar, Home, End and mode switches. */
  scrollToPage(pageIndex: number): void;
  /** One `Passo de rolagem`. `held`: the key repeats, no animation. */
  scrollStep(direction: 1 | -1, held?: boolean): void;
  /** `Por passo`: a step that, like `autoScrollBy`, stops at the bottom of the last page. */
  autoScrollStep(): void;
  /**
   * Automatic scroll: whole pixels down, never past the bottom of the last page into the end card.
   * `false` means stop: the end was read (the last page is reported by then), or the pages have
   * nothing to scroll (nothing is reported), or there is no page. `true` means go on: it moved, or
   * `pixels` was 0, or the strip is at that end and the last page is still loading, so nothing moved
   * or was reported and the next call asks again.
   */
  autoScrollBy(pixels: number): boolean;
  /** The window reached the bottom of the last page, or is below it. */
  isAtAutoScrollEnd(): boolean;
  /** At that end with nothing left for the automatic scroll to report. */
  isAutoScrollDone(): boolean;
}

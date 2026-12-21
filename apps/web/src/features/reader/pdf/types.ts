// Shared contract of the PDF reader (spec 09). Owned by the coordinator: workers import it,
// never edit it.

/** Size of a page at scale 1 (`page.getViewport({ scale: 1 })`, `/Rotate` applied), in PDF units. */
export interface PdfPageSize {
  width: number;
  height: number;
}

/** A box size in CSS px. */
export interface CssSize {
  width: number;
  height: number;
}

/** One entry of `pdf.getOutline()` (only the fields the reader uses), nested through `items`. */
export interface OutlineItem {
  title: string;
  /** Named destination (string), explicit destination (array) or none. */
  dest: string | readonly unknown[] | null;
  url: string | null;
  items: OutlineItem[];
}

export type PdfStatus = 'loading' | 'ready' | 'missing' | 'password' | 'corrupt';

/** Panels of the PDF HUD; at most one is open. */
export type PdfPanel = 'none' | 'outline' | 'files' | 'shortcuts';

/** What a key asks the reader to do (`input-handler.ts`). */
export type PdfAction =
  | 'previousPage'
  | 'nextPage'
  | 'firstPage'
  | 'lastPage'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'toggleHud'
  | 'outline'
  | 'files'
  | 'fullscreen'
  | 'shortcuts'
  | 'escape';

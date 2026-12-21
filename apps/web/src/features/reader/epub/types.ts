// Shared contract of the EPUB reader (spec 08). Owned by the coordinator: workers import it,
// never edit it.

/** `blob:` URLs of the four woff2 files used inside the book iframe (`book-fonts.ts`). */
export interface BookFontUrls {
  literataNormal: string;
  literataItalic: string;
  jakartaNormal: string;
  jakartaItalic: string;
}

/** One entry of foliate's `book.toc` (nested through `subitems`). */
export interface EpubTocItem {
  label: string;
  href: string;
  subitems?: EpubTocItem[] | null;
}

export type EpubStatus = 'loading' | 'ready' | 'missing' | 'corrupt';

/** Panels of the EPUB HUD; at most one is open. */
export type EpubPanel = 'none' | 'toc' | 'files' | 'appearance' | 'shortcuts';

/** What a key or a tap asks the reader to do (`input-handler.ts`). */
export type EpubAction =
  | 'left'
  | 'right'
  | 'next'
  | 'first'
  | 'last'
  | 'toggleHud'
  | 'toc'
  | 'files'
  | 'appearance'
  | 'fullscreen'
  | 'shortcuts'
  | 'escape';

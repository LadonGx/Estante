// Shared contract of the EPUB reader (spec 08).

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
  /** Missing in an entry that is only a heading. */
  href?: string | null;
  subitems?: EpubTocItem[] | null;
}

export type EpubStatus = 'loading' | 'ready' | 'missing' | 'corrupt';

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

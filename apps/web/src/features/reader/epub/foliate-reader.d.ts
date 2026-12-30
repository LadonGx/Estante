// Typings for the vendored foliate-js modules used by the EPUB reader (spec 08). Only what the
// reader touches is declared. This file must stay a script (no top-level import/export): its
// `declare module` blocks merge with `features/import/foliate-epub.d.ts` for `epub.js`.

declare module '*vendor/foliate-js/epub.js' {
  export interface FoliateTocEntry {
    label: string;
    href: string;
    subitems?: FoliateTocEntry[] | null;
  }

  export interface FoliateSectionInfo {
    id: string;
    /** `'no'` for non-linear spine items. */
    linear?: string;
    size: number;
    /** The URL of the section's document; rejects when the zip entry or a resource is broken. */
    load(): Promise<string | null>;
  }

  export interface FoliateTransformLoadDetail {
    type: string;
    isScript: boolean;
    allow: boolean | Promise<boolean>;
  }

  export interface FoliateTransformDataDetail {
    readonly name: string;
    /** A string, a blob or a promise of one (it may reject). */
    data: unknown;
    type: string;
  }

  // Merges into the `EPUB` class declared by `features/import/foliate-epub.d.ts`.
  export interface EPUB {
    /** `load` and `data` events of the resource loader: foliate's official rewrite hook. */
    transformTarget: EventTarget;
    sections: FoliateSectionInfo[];
    toc?: FoliateTocEntry[];
    rendition?: { layout?: string; spread?: string };
    /** Page progression: `'rtl'` or `'ltr'` (or undefined). */
    dir?: string;
    /** Section an `href` of the book leads to; `null` when it is no file of it. */
    resolveHref(href: string): { index: number } | null;
  }
}

declare module '*vendor/foliate-js/view.js' {
  export interface FoliateViewSection {
    linear?: string;
  }

  export interface FoliateViewTocItem {
    label: string;
    href: string;
    subitems?: FoliateViewTocItem[] | null;
  }

  /** The book object `view.open()` takes (an `EPUB` satisfies it). */
  export interface FoliateViewBook {
    sections: FoliateViewSection[];
    toc?: FoliateViewTocItem[];
    rendition?: { layout?: string };
    dir?: string;
  }

  /** `foliate-paginator` (reflowable) or `foliate-fxl` (fixed layout). */
  export interface FoliateRenderer extends HTMLElement {
    /** Paginator only. */
    setStyles?(styles: string | [string, string]): void;
    /** Paginator only: last page of the last linear section. */
    readonly atEnd?: boolean;
    /** Paginator only. */
    firstSection?(): Promise<void>;
    /** Paginator only. */
    lastSection?(): Promise<void>;
    /** Both renderers: `anchor` is a fraction (0..1), a Range/Element or a `(doc) => …` function. */
    goTo?(target: { index: number; anchor?: unknown }): Promise<void>;
    next?(distance?: number): Promise<void>;
    prev?(distance?: number): Promise<void>;
    /** Paginator only: shows the anchor and holds it through later layouts. */
    scrollToAnchor?(anchor: Range | number): Promise<void>;
    /** Fixed layout only: the spread (and side) a section is shown in. */
    getSpreadOf?(section: FoliateViewSection): { index: number; side: string } | undefined;
    /** Fixed layout only: `rendition:spread` of the book (`none`, `landscape`, `portrait`, `both`…). */
    readonly spread?: string;
  }

  export interface FoliateRelocateDetail {
    reason?: string;
    /** `undefined` when the book has no section progress. */
    fraction?: number;
    /** `section.current` is the index of the section (there is no `index`). */
    section?: { current: number; total: number };
    tocItem?: { label?: string; href?: string } | null;
    cfi?: string;
    range?: Range | null;
  }

  export interface FoliateLoadDetail {
    doc: Document;
    index: number;
  }

  export interface FoliateExternalLinkDetail {
    a: Element;
    href_: string;
  }

  export interface FoliateResolvedTarget {
    index: number;
    anchor: unknown;
  }

  export class View extends HTMLElement {
    book?: FoliateViewBook;
    renderer: FoliateRenderer;
    isFixedLayout: boolean;
    /** The detail of the last relocation, set before the renderer's own listeners run. */
    lastLocation?: FoliateRelocateDetail | null;
    /** Where each section starts, from 0 to 1, with one more entry for the end of the book. */
    getSectionFractions(): number[];
    goToFraction(fraction: number): Promise<void>;
    open(book: FoliateViewBook): Promise<void>;
    close(): void;
    init(options: { lastLocation?: string; showTextStart?: boolean }): Promise<void>;
    /** `undefined` when the jump failed. */
    goTo(target: string | number): Promise<unknown>;
    goLeft(): Promise<void>;
    goRight(): Promise<void>;
    next(distance?: number): Promise<void>;
    prev(distance?: number): Promise<void>;
    /** `null` for a string that is no CFI and no known href; `undefined` when resolving failed. */
    resolveNavigation(target: string | number): FoliateResolvedTarget | null | undefined;
  }
}

/** The table of contents of an open book, as the panel and the top of the reader need it. */
import { PDF_LABELS } from '../../../constants/labels';
import type { ContentsNode } from '../shared/reader-contents-panel';
import type { EpubTocItem } from './types';

/** An entry that leads to a section of the book. */
export interface ContentsEntry {
  /** The same id the panel has for it. */
  id: string;
  label: string;
  href: string;
}

export interface BookContents {
  /** Every entry, also the ones that lead nowhere (disabled). */
  nodes: ContentsNode[];
  /** Flat, in book order: what "Cap. 3 / 6" counts. */
  entries: ContentsEntry[];
  /**
   * Index in `entries` of the entry the engine says the reader is in; -1 before the first one.
   * Told apart by identity: two entries may have the same `href`.
   */
  indexOf(item: object | null | undefined): number;
}

export const NO_CONTENTS: BookContents = { nodes: [], entries: [], indexOf: () => -1 };

interface ContentsBook {
  sections: ReadonlyArray<unknown>;
  resolveHref(href: string): { index: number } | null;
}

function sectionOf(book: ContentsBook, href: string | null | undefined): number | null {
  if (!href) return null;
  try {
    const index = book.resolveHref(href)?.index;
    return index !== undefined && index >= 0 && index < book.sections.length ? index : null;
  } catch {
    // A malformed escape in the link.
    return null;
  }
}

/** `fractions` is `view.getSectionFractions()`: where each section starts, from 0 to 1. */
export function buildContents(
  toc: ReadonlyArray<EpubTocItem> | null | undefined,
  book: ContentsBook,
  fractions: ReadonlyArray<number>,
): BookContents {
  const entries: ContentsEntry[] = [];
  const positions = new Map<object, number>();
  const numbered = new Set<number>();
  let count = 0;

  const build = (items: ReadonlyArray<EpubTocItem>): ContentsNode[] =>
    items.map((item) => {
      const id = String(count++);
      const label = item.label ?? '';
      const section = sectionOf(book, item.href);
      let start: number | null = null;

      if (section !== null && item.href) {
        entries.push({ id, label, href: item.href });
        const fraction = fractions[section];
        // Only the first entry of a section starts where the section does.
        if (!numbered.has(section) && fraction !== undefined && Number.isFinite(fraction)) {
          start = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
        }
        numbered.add(section);
      }
      positions.set(item, entries.length - 1);

      return {
        id,
        label,
        start,
        disabled: section === null,
        disabledHint: section === null ? PDF_LABELS.outlineUnavailable : undefined,
        children: build(item.subitems ?? []),
      };
    });

  const nodes = build(toc ?? []);
  return {
    nodes,
    entries,
    indexOf: (item) => (item ? (positions.get(item) ?? -1) : -1),
  };
}

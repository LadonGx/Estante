/**
 * A section that cannot be loaded must not take the reader with it (spec 12). foliate's paginator
 * stops turning pages after a rejected `load`, so a failed section loads a safe empty page instead,
 * and the reader covers it with "A página N não abriu".
 */
import type { EPUB } from '../../../vendor/foliate-js/epub.js';
import { safeUnavailablePage } from './sanitize';

export interface SectionGuard {
  /** Indices of the sections whose last load failed. */
  failed: ReadonlySet<number>;
  release(): void;
}

export function guardSections(book: Pick<EPUB, 'sections'>): SectionGuard {
  const failed = new Set<number>();
  let placeholder: string | null = null;

  book.sections.forEach((section, index) => {
    if (typeof section.load !== 'function') return;
    const load = section.load.bind(section);
    section.load = async () => {
      try {
        const source = await load();
        if (source) {
          failed.delete(index);
          return source;
        }
        console.error(`Section ${index} of the book is empty`);
      } catch (error) {
        console.error('Could not load a section of the book', error);
      }
      failed.add(index);
      placeholder ??= URL.createObjectURL(
        new Blob([safeUnavailablePage()], { type: 'application/xhtml+xml' }),
      );
      return placeholder;
    };
  });

  return {
    failed,
    release() {
      if (placeholder !== null) URL.revokeObjectURL(placeholder);
      placeholder = null;
    },
  };
}

/** The next (or, with `-1`, previous) linear section; `null` when there is none. */
export function adjacentSection(
  sections: ReadonlyArray<{ linear?: string }>,
  index: number,
  step: 1 | -1,
): number | null {
  for (let next = index + step; next >= 0 && next < sections.length; next += step) {
    if (sections[next]?.linear !== 'no') return next;
  }
  return null;
}

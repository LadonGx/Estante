import { describe, expect, it } from 'vitest';
import {
  toSortTitle,
  type Category,
  type Progress,
  type Work,
  type WorkCategory,
  type WorkFile,
  type WorkKind,
  defaultWorkFields,
} from '@estante/shared';
import type { LibrarySnapshot } from '../../data/repos/library-repo';
import {
  buildLibraryEntries,
  parseLibraryTab,
  selectContinueReading,
  selectLibrary,
} from './queries';

const SHA = 'a'.repeat(64);
const T0 = '2026-01-01T00:00:00.000Z';

let idCounter = 0;
function nextId(): string {
  idCounter += 1;
  return `0190a000-0000-7000-8000-${String(idCounter).padStart(12, '0')}`;
}

interface WorkInput {
  title: string;
  kind?: WorkKind;
  lastReadAt?: string | null;
  createdAt?: string;
}

function makeWork(input: WorkInput): Work {
  return {
    id: nextId(),
    createdAt: input.createdAt ?? T0,
    updatedAt: input.createdAt ?? T0,
    deletedAt: null,
    ownerId: null,
    title: input.title,
    sortTitle: toSortTitle(input.title),
    seriesKey: null,
    kind: input.kind ?? 'manga',
    authors: [],
    description: null,
    genres: [],
    year: null,
    coverKey: null,
    lastReadAt: input.lastReadAt ?? null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
  };
}

function makeFile(work: Work, sortIndex: number): WorkFile {
  return {
    id: nextId(),
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
    ownerId: null,
    workId: work.id,
    fileName: `file-${sortIndex}.cbz`,
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 1024,
    sourceSha256: SHA,
    sha256: SHA,
    storageKey: `storage-${sortIndex}`,
    coverKey: null,
    label: `Capítulo ${sortIndex + 1}`,
    title: null,
    number: sortIndex + 1,
    volume: null,
    sortIndex,
    pageCount: 20,
    importedAt: T0,
  };
}

interface ProgressInput {
  file: WorkFile;
  fraction?: number;
  completed?: boolean;
  lastReadAt?: string | null;
}

function makeProgress(input: ProgressInput): Progress {
  return {
    id: nextId(),
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
    ownerId: null,
    workId: input.file.workId,
    workFileId: input.file.id,
    locator: null,
    fraction: input.fraction ?? 0,
    completed: input.completed ?? false,
    lastReadAt: input.lastReadAt ?? null,
  };
}

function makeCategory(name: string, sortIndex = 0): Category {
  return {
    id: nextId(),
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
    ownerId: null,
    name,
    sortIndex,
  };
}

function makeLink(work: Work, category: Category): WorkCategory {
  return {
    id: nextId(),
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
    ownerId: null,
    workId: work.id,
    categoryId: category.id,
  };
}

function snapshotOf(input: Partial<LibrarySnapshot>): LibrarySnapshot {
  return { works: [], files: [], progress: [], categories: [], links: [], ...input };
}

describe('buildLibraryEntries', () => {
  it('builds one entry per work with files, with counts, current file, fraction and categories', () => {
    const work = makeWork({ title: 'Obra com capítulos' });
    const emptyWork = makeWork({ title: 'Sem arquivos' });
    const chapter1 = makeFile(work, 0);
    const chapter2 = makeFile(work, 1);
    const chapter3 = makeFile(work, 2);
    const category = makeCategory('Favoritos');

    const entries = buildLibraryEntries(
      snapshotOf({
        works: [work, emptyWork],
        files: [chapter3, chapter1, chapter2],
        progress: [
          makeProgress({
            file: chapter1,
            fraction: 1,
            completed: true,
            lastReadAt: '2026-01-02T00:00:00.000Z',
          }),
          makeProgress({ file: chapter2, fraction: 0.5, lastReadAt: '2026-01-03T00:00:00.000Z' }),
        ],
        categories: [category],
        links: [makeLink(work, category)],
      }),
    );

    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect(entry?.work).toBe(work);
    expect(entry?.fileCount).toBe(3);
    expect(entry?.unreadCount).toBe(2);
    expect(entry?.current.file).toBe(chapter2);
    expect(entry?.current.mode).toBe('continue');
    expect(entry?.currentFraction).toBe(0.5);
    expect(entry?.categoryIds).toEqual([category.id]);
  });

  it('continues a mixed work in reading order: the next volume, not the next number', () => {
    const work = makeWork({ title: 'Volumes e capítulos' });
    const volume1 = { ...makeFile(work, 1), volume: 1, number: null };
    const volume2 = { ...makeFile(work, 2), volume: 2, number: null };
    const chapter1 = { ...makeFile(work, 1), number: 1 };

    const [entry] = buildLibraryEntries(
      snapshotOf({
        works: [work],
        files: [chapter1, volume2, volume1],
        progress: [makeProgress({ file: volume1, completed: true })],
      }),
    );

    // By `sortIndex` alone Cap. 1 would come before Vol. 2.
    expect(entry?.current.file).toBe(volume2);
  });

  it('counts every file without progress as unread and resolves the first file without progress', () => {
    const work = makeWork({ title: 'Nunca aberta' });
    const chapter1 = makeFile(work, 0);
    const chapter2 = makeFile(work, 1);

    const [entry] = buildLibraryEntries(snapshotOf({ works: [work], files: [chapter2, chapter1] }));

    expect(entry?.fileCount).toBe(2);
    expect(entry?.unreadCount).toBe(2);
    expect(entry?.current.file).toBe(chapter1);
    expect(entry?.current.mode).toBe('start');
    expect(entry?.currentFraction).toBe(0);
    expect(entry?.categoryIds).toEqual([]);
  });
});

describe('current progress and search', () => {
  it('carries the progress row of the current file, or null without one', () => {
    const started = makeWork({ title: 'Começada' });
    const untouched = makeWork({ title: 'Parada' });
    const file = makeFile(started, 0);
    const row = makeProgress({ file, fraction: 0.4 });

    const entries = buildLibraryEntries(
      snapshotOf({
        works: [started, untouched],
        files: [file, makeFile(untouched, 0)],
        progress: [row],
      }),
    );

    expect(entries.map((entry) => entry.currentProgress)).toEqual([row, null]);
  });

  it('matches the title or any author, ignoring case and accents', () => {
    const work = makeWork({ title: 'Arquitetura do Silêncio' });
    work.authors = ['Helena Vasconcelos', 'João Ávila'];
    const entries = buildLibraryEntries(snapshotOf({ works: [work], files: [makeFile(work, 0)] }));
    const search = (term: string): number =>
      selectLibrary(entries, { tab: { type: 'all' }, search: term, sort: 'title' }).length;

    expect(['silencio', 'ARQUITETURA', 'avila', 'joão', 'Vasconcelos'].map(search)).toEqual([
      1, 1, 1, 1, 1,
    ]);
    expect(search('neblina')).toBe(0);
  });
});

function buildFixture() {
  const category = makeCategory('Favoritos');

  const reading = makeWork({ title: 'Em andamento', lastReadAt: '2026-03-01T10:00:00.000Z' });
  const readingChapter1 = makeFile(reading, 0);
  const readingChapter2 = makeFile(reading, 1);

  const handMarked = makeWork({ title: 'Marcada à mão' });
  const handChapter1 = makeFile(handMarked, 0);
  const handChapter2 = makeFile(handMarked, 1);

  const finished = makeWork({ title: 'Terminada', lastReadAt: '2026-02-20T10:00:00.000Z' });
  const finishedChapter1 = makeFile(finished, 0);
  const finishedChapter2 = makeFile(finished, 1);

  const book = makeWork({ title: 'Um livro', kind: 'book' });
  const bookFile = makeFile(book, 0);

  const categorized = makeWork({ title: 'Na categoria' });
  const categorizedFile = makeFile(categorized, 0);

  const entries = buildLibraryEntries(
    snapshotOf({
      works: [reading, handMarked, finished, book, categorized],
      files: [
        readingChapter1,
        readingChapter2,
        handChapter1,
        handChapter2,
        finishedChapter1,
        finishedChapter2,
        bookFile,
        categorizedFile,
      ],
      progress: [
        makeProgress({
          file: readingChapter1,
          fraction: 1,
          completed: true,
          lastReadAt: '2026-02-01T10:00:00.000Z',
        }),
        makeProgress({
          file: readingChapter2,
          fraction: 0.3,
          lastReadAt: '2026-03-01T10:00:00.000Z',
        }),
        makeProgress({ file: handChapter1, fraction: 1, completed: true }),
        makeProgress({ file: handChapter2, fraction: 1, completed: true }),
        makeProgress({
          file: finishedChapter1,
          fraction: 1,
          completed: true,
          lastReadAt: '2026-02-10T10:00:00.000Z',
        }),
        makeProgress({
          file: finishedChapter2,
          fraction: 1,
          completed: true,
          lastReadAt: '2026-02-20T10:00:00.000Z',
        }),
      ],
      categories: [category],
      links: [makeLink(categorized, category)],
    }),
  );

  return { entries, category, reading, handMarked, finished, book, categorized };
}

function titlesOf(entries: ReturnType<typeof buildLibraryEntries>): string[] {
  return entries.map((entry) => entry.work.title);
}

describe('selectLibrary tab rules', () => {
  it('"Todos" keeps every entry', () => {
    const { entries } = buildFixture();
    expect(
      selectLibrary(entries, { tab: { type: 'all' }, search: '', sort: 'title' }),
    ).toHaveLength(entries.length);
  });

  it('"Lendo" keeps works in progress only', () => {
    const { entries, reading } = buildFixture();
    const selected = selectLibrary(entries, {
      tab: { type: 'reading' },
      search: '',
      sort: 'title',
    });
    expect(selected.map((entry) => entry.work)).toEqual([reading]);
  });

  it('"Concluídos" keeps works whose active files are all completed', () => {
    const { entries, handMarked, finished } = buildFixture();
    const selected = selectLibrary(entries, {
      tab: { type: 'completed' },
      search: '',
      sort: 'title',
    });
    expect(titlesOf(selected).sort()).toEqual([handMarked.title, finished.title].sort());
  });

  it('a kind tab keeps works of that kind', () => {
    const { entries, book } = buildFixture();
    const selected = selectLibrary(entries, {
      tab: { type: 'kind', kind: 'book' },
      search: '',
      sort: 'title',
    });
    expect(selected.map((entry) => entry.work)).toEqual([book]);
  });

  it('a category tab keeps works linked to it', () => {
    const { entries, categorized, category } = buildFixture();
    const selected = selectLibrary(entries, {
      tab: { type: 'category', categoryId: category.id },
      search: '',
      sort: 'title',
    });
    expect(selected.map((entry) => entry.work)).toEqual([categorized]);
  });
});

describe('selectLibrary search', () => {
  function searchEntries(): ReturnType<typeof buildLibraryEntries> {
    const accented = makeWork({ title: 'Mangá Urbano' });
    const plain = makeWork({ title: 'Outra coisa' });
    return buildLibraryEntries(
      snapshotOf({
        works: [accented, plain],
        files: [makeFile(accented, 0), makeFile(plain, 0)],
      }),
    );
  }

  it('matches accent- and case-insensitively', () => {
    const entries = searchEntries();
    const selected = selectLibrary(entries, {
      tab: { type: 'all' },
      search: 'manga',
      sort: 'title',
    });
    expect(titlesOf(selected)).toEqual(['Mangá Urbano']);
  });

  it('trims the term and ignores an empty search', () => {
    const entries = searchEntries();
    expect(
      selectLibrary(entries, { tab: { type: 'all' }, search: '   ', sort: 'title' }),
    ).toHaveLength(2);
    expect(
      titlesOf(selectLibrary(entries, { tab: { type: 'all' }, search: '  MANGA ', sort: 'title' })),
    ).toEqual(['Mangá Urbano']);
  });

  it('filters within the active tab', () => {
    const entries = searchEntries();
    const selected = selectLibrary(entries, {
      tab: { type: 'kind', kind: 'book' },
      search: 'manga',
      sort: 'title',
    });
    expect(selected).toEqual([]);
  });
});

describe('selectLibrary sorts', () => {
  function sortFixture() {
    const beta = makeWork({
      title: 'Beta',
      createdAt: '2026-01-02T00:00:00.000Z',
      lastReadAt: null,
    });
    const alpha = makeWork({
      title: 'Alpha',
      createdAt: '2026-01-02T00:00:00.000Z',
      lastReadAt: '2026-02-01T00:00:00.000Z',
    });
    const gamma = makeWork({
      title: 'Gamma',
      createdAt: '2026-01-03T00:00:00.000Z',
      lastReadAt: '2026-02-05T00:00:00.000Z',
    });

    return buildLibraryEntries(
      snapshotOf({
        works: [beta, alpha, gamma],
        files: [makeFile(beta, 0), makeFile(alpha, 0), makeFile(gamma, 0)],
      }),
    );
  }

  it('"title" sorts by sortTitle ascending', () => {
    const selected = selectLibrary(sortFixture(), {
      tab: { type: 'all' },
      search: '',
      sort: 'title',
    });
    expect(titlesOf(selected)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('"lastRead" sorts by lastReadAt descending, nulls last', () => {
    const selected = selectLibrary(sortFixture(), {
      tab: { type: 'all' },
      search: '',
      sort: 'lastRead',
    });
    expect(titlesOf(selected)).toEqual(['Gamma', 'Alpha', 'Beta']);
  });

  it('"lastRead" breaks ties by sortTitle ascending', () => {
    const zeta = makeWork({ title: 'Zeta', lastReadAt: '2026-02-01T00:00:00.000Z' });
    const delta = makeWork({ title: 'Delta', lastReadAt: '2026-02-01T00:00:00.000Z' });
    const entries = buildLibraryEntries(
      snapshotOf({
        works: [zeta, delta],
        files: [makeFile(zeta, 0), makeFile(delta, 0)],
      }),
    );

    const selected = selectLibrary(entries, {
      tab: { type: 'all' },
      search: '',
      sort: 'lastRead',
    });
    expect(titlesOf(selected)).toEqual(['Delta', 'Zeta']);
  });

  it('"added" sorts by createdAt descending and breaks ties by sortTitle ascending', () => {
    const selected = selectLibrary(sortFixture(), {
      tab: { type: 'all' },
      search: '',
      sort: 'added',
    });
    expect(titlesOf(selected)).toEqual(['Gamma', 'Alpha', 'Beta']);
  });

  it('never mutates the input array', () => {
    const entries = sortFixture();
    const before = [...entries];
    const selected = selectLibrary(entries, {
      tab: { type: 'all' },
      search: '',
      sort: 'title',
    });

    expect(entries).toEqual(before);
    expect(selected).not.toBe(entries);
  });
});

describe('selectContinueReading', () => {
  it('keeps works in progress ordered by lastReadAt, max 10', () => {
    const works: Work[] = [];
    const files: WorkFile[] = [];
    const progress: Progress[] = [];

    for (let index = 0; index < 12; index += 1) {
      const lastReadAt = `2026-02-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`;
      const work = makeWork({ title: `Obra ${index}`, lastReadAt });
      const file = makeFile(work, 0);
      works.push(work);
      files.push(file);
      progress.push(makeProgress({ file, fraction: 0.5, lastReadAt }));
    }

    const entries = buildLibraryEntries(snapshotOf({ works, files, progress }));
    const selected = selectContinueReading(entries);

    expect(selected).toHaveLength(10);
    expect(titlesOf(selected)).toEqual([
      'Obra 11',
      'Obra 10',
      'Obra 9',
      'Obra 8',
      'Obra 7',
      'Obra 6',
      'Obra 5',
      'Obra 4',
      'Obra 3',
      'Obra 2',
    ]);
  });

  it('excludes works whose files were only marked read by hand and finished works', () => {
    const { entries } = buildFixture();
    const selected = selectContinueReading(entries);
    expect(titlesOf(selected)).toEqual(['Em andamento']);
  });

  it('keeps a work when chapter 3 was marked read by hand, pointing to chapter 4, same position', () => {
    const work = makeWork({ title: 'Série', lastReadAt: '2026-02-10T10:00:00.000Z' });
    const chapters = [0, 1, 2, 3, 4].map((sortIndex) => makeFile(work, sortIndex));
    const other = makeWork({ title: 'Mais recente', lastReadAt: '2026-03-01T10:00:00.000Z' });
    const otherFile = makeFile(other, 0);

    const entries = buildLibraryEntries(
      snapshotOf({
        works: [work, other],
        files: [...chapters, otherFile],
        progress: [
          makeProgress({
            file: chapters[0]!,
            fraction: 1,
            completed: true,
            lastReadAt: '2026-02-01T10:00:00.000Z',
          }),
          makeProgress({
            file: chapters[1]!,
            fraction: 1,
            completed: true,
            lastReadAt: '2026-02-05T10:00:00.000Z',
          }),
          // Chapter 3 marked by hand: completed, but no `lastReadAt`.
          makeProgress({ file: chapters[2]!, fraction: 1, completed: true }),
          makeProgress({
            file: otherFile,
            fraction: 0.2,
            lastReadAt: '2026-03-01T10:00:00.000Z',
          }),
        ],
      }),
    );

    const selected = selectContinueReading(entries);
    expect(titlesOf(selected)).toEqual(['Mais recente', 'Série']);
    const entry = selected[1];
    expect(entry?.current.file).toBe(chapters[3]);
    expect(entry?.current.mode).toBe('continue');
    expect(entry?.currentFraction).toBe(0);
  });
});

describe('parseLibraryTab', () => {
  const category = makeCategory('Favoritos');

  it('maps the fixed values', () => {
    expect(parseLibraryTab(null, [])).toEqual({ type: 'all' });
    expect(parseLibraryTab('', [])).toEqual({ type: 'all' });
    expect(parseLibraryTab('lendo', [])).toEqual({ type: 'reading' });
    expect(parseLibraryTab('concluidos', [])).toEqual({ type: 'completed' });
    expect(parseLibraryTab('manga', [])).toEqual({ type: 'kind', kind: 'manga' });
    expect(parseLibraryTab('comic', [])).toEqual({ type: 'kind', kind: 'comic' });
    expect(parseLibraryTab('book', [])).toEqual({ type: 'kind', kind: 'book' });
    expect(parseLibraryTab('document', [])).toEqual({ type: 'kind', kind: 'document' });
  });

  it('maps an active category id', () => {
    expect(parseLibraryTab(category.id, [category])).toEqual({
      type: 'category',
      categoryId: category.id,
    });
  });

  it('falls back to all for an unknown value or a deleted category id', () => {
    expect(parseLibraryTab('nao-existe', [category])).toEqual({ type: 'all' });
    const deletedCategoryId = '0190a000-0000-7000-8000-000000009999';
    expect(parseLibraryTab(deletedCategoryId, [category])).toEqual({ type: 'all' });
  });
});

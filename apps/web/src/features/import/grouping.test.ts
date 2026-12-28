import { describe, expect, it } from 'vitest';
import {
  fileTitle,
  fillMissingWorkFields,
  normalizeSeriesKey,
  resolveKind,
  titleFromFileName,
  workCoverKey,
  type WorkFillableFields,
} from './grouping';

describe('normalizeSeriesKey', () => {
  it('matches accented, mixed-case and irregularly spaced series names', () => {
    expect(normalizeSeriesKey('Coleção Teste')).toBe('colecao teste');
    expect(normalizeSeriesKey('  colecao   TESTE ')).toBe('colecao teste');
    expect(normalizeSeriesKey('Coleção Teste')).toBe(normalizeSeriesKey('  colecao   TESTE '));
  });

  it('strips combining marks and collapses tabs/newlines', () => {
    expect(normalizeSeriesKey('Ação\t&\nAventura — Épica!')).toBe('acao & aventura — epica!');
  });

  it('returns null for null, undefined or blank values', () => {
    expect(normalizeSeriesKey(null)).toBeNull();
    expect(normalizeSeriesKey(undefined)).toBeNull();
    expect(normalizeSeriesKey('')).toBeNull();
    expect(normalizeSeriesKey('   \t\n  ')).toBeNull();
  });
});

describe('titleFromFileName', () => {
  it('strips the extension and replaces underscores with spaces', () => {
    expect(titleFromFileName('Minha_Historia_Vol_01.cbz')).toBe('Minha Historia Vol 01');
    expect(titleFromFileName('livro.edicao.2.epub')).toBe('livro.edicao.2');
    expect(titleFromFileName('  relatorio__final .pdf ')).toBe('relatorio final');
  });

  it('falls back to the raw name without extension when underscores leave it empty', () => {
    expect(titleFromFileName('___.cbz')).toBe('___');
  });

  it('falls back to Sem título when the name is blank', () => {
    expect(titleFromFileName('')).toBe('Sem título');
    expect(titleFromFileName('    ')).toBe('Sem título');
  });
});

describe('fileTitle', () => {
  it('uses trimmed metadata title when available, otherwise falls back to file name', () => {
    expect(fileTitle('  O Começo  ', 'arquivo_01.epub')).toBe('O Começo');
    expect(fileTitle('   ', 'arquivo_01.epub')).toBe('arquivo 01');
    expect(fileTitle(null, 'arquivo_01.pdf')).toBe('arquivo 01');
  });
});

describe('resolveKind', () => {
  it.each([
    { format: 'epub' as const, comicInfoKind: null, batchKind: 'manga' as const, expected: 'book' },
    {
      format: 'epub' as const,
      comicInfoKind: 'manga' as const,
      batchKind: 'comic' as const,
      expected: 'book',
    },
    {
      format: 'pdf' as const,
      comicInfoKind: null,
      batchKind: 'manga' as const,
      expected: 'document',
    },
    {
      format: 'pdf' as const,
      comicInfoKind: 'comic' as const,
      batchKind: 'manga' as const,
      expected: 'document',
    },
    {
      format: 'cbz' as const,
      comicInfoKind: 'manga' as const,
      batchKind: 'comic' as const,
      expected: 'manga',
    },
    {
      format: 'cbz' as const,
      comicInfoKind: 'comic' as const,
      batchKind: 'manga' as const,
      expected: 'comic',
    },
    {
      format: 'cbz' as const,
      comicInfoKind: null,
      batchKind: 'manga' as const,
      expected: 'manga',
    },
    {
      format: 'cbz' as const,
      comicInfoKind: null,
      batchKind: 'comic' as const,
      expected: 'comic',
    },
    {
      format: 'cbr' as const,
      comicInfoKind: null,
      batchKind: 'manga' as const,
      expected: 'manga',
    },
    {
      format: 'cbr' as const,
      comicInfoKind: 'comic' as const,
      batchKind: 'manga' as const,
      expected: 'comic',
    },
  ])(
    'maps format=$format comicInfoKind=$comicInfoKind batchKind=$batchKind -> $expected',
    ({ format, comicInfoKind, batchKind, expected }) => {
      expect(resolveKind({ format, comicInfoKind, batchKind })).toBe(expected);
    },
  );
});

describe('fillMissingWorkFields', () => {
  const emptyWork: WorkFillableFields = {
    authors: [],
    description: null,
    genres: [],
    year: null,
  };

  it('fills only empty fields from incoming metadata', () => {
    const existing: WorkFillableFields = {
      authors: ['Autor Original'],
      description: null,
      genres: [],
      year: 2020,
    };
    const incoming: WorkFillableFields = {
      authors: ['Outro Autor'],
      description: '  Sinopse nova  ',
      genres: ['Fantasia', '  ', 'Aventura'],
      year: 2025,
    };

    expect(fillMissingWorkFields(existing, incoming)).toEqual({
      description: 'Sinopse nova',
      genres: ['Fantasia', 'Aventura'],
    });
  });

  it('never overwrites existing values even when incoming has different data', () => {
    const existing: WorkFillableFields = {
      authors: ['Autor A'],
      description: 'Descrição original',
      genres: ['Sci-Fi'],
      year: 1999,
    };
    const incoming: WorkFillableFields = {
      authors: ['Autor B'],
      description: 'Descrição substituta',
      genres: ['Drama'],
      year: 2024,
    };

    expect(fillMissingWorkFields(existing, incoming)).toEqual({});
  });

  it('treats blank existing description as empty and ignores blank incoming values', () => {
    const existing: WorkFillableFields = {
      ...emptyWork,
      description: '   ',
    };
    const incoming: WorkFillableFields = {
      authors: ['  ', 'Autora'],
      description: '   ',
      genres: [],
      year: 2022,
    };

    expect(fillMissingWorkFields(existing, incoming)).toEqual({
      authors: ['Autora'],
      year: 2022,
    });
  });
});

describe('workCoverKey', () => {
  it('returns null when there are no files', () => {
    expect(workCoverKey([])).toBeNull();
  });

  it('picks the cover of Vol. 1 even when imported after Vol. 3', () => {
    const vol3 = {
      id: 'file-vol3',
      sortIndex: 3,
      volume: 3,
      number: null,
      fileName: 'saga_vol_3.cbz',
      importedAt: '2026-01-01T10:00:00.000Z',
      coverKey: 'covers/file-vol3',
    };
    const vol1 = {
      id: 'file-vol1',
      sortIndex: 1,
      volume: 1,
      number: null,
      fileName: 'saga_vol_1.cbz',
      importedAt: '2026-01-02T10:00:00.000Z',
      coverKey: 'covers/file-vol1',
    };
    const vol2 = {
      id: 'file-vol2',
      sortIndex: 2,
      volume: 2,
      number: null,
      fileName: 'saga_vol_2.cbz',
      importedAt: '2026-01-01T12:00:00.000Z',
      coverKey: 'covers/file-vol2',
    };

    const files = [vol3, vol2, vol1];
    expect(workCoverKey(files)).toBe('covers/file-vol1');
    // does not mutate the input array
    expect(files.map((file) => file.id)).toEqual(['file-vol3', 'file-vol2', 'file-vol1']);
  });

  it('returns null when the first file in reading order has no cover', () => {
    const vol1 = {
      id: 'file-vol1',
      sortIndex: 1,
      volume: 1,
      number: null,
      fileName: 'saga_vol_1.cbz',
      importedAt: '2026-01-02T10:00:00.000Z',
      coverKey: null,
    };
    const vol2 = {
      id: 'file-vol2',
      sortIndex: 2,
      volume: 2,
      number: null,
      fileName: 'saga_vol_2.cbz',
      importedAt: '2026-01-01T10:00:00.000Z',
      coverKey: 'covers/file-vol2',
    };

    expect(workCoverKey([vol2, vol1])).toBeNull();
  });

  it('takes the cover of the loose volume that opens a work with chapters too', () => {
    const file = {
      fileName: 'saga.cbz',
      importedAt: '2026-01-01T10:00:00.000Z',
    };
    const chapter = { ...file, id: 'c1', sortIndex: 1, volume: null, number: 1, coverKey: 'c1' };
    const volume = { ...file, id: 'v2', sortIndex: 2, volume: 2, number: null, coverKey: 'v2' };

    expect(workCoverKey([chapter, volume])).toBe('v2');
  });
});

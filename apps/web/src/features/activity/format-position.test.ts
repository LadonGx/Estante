import { describe, expect, it } from 'vitest';
import type { Locator, Progress, WorkFile } from '@estante/shared';
import { formatPosition } from './format-position';

function makeFile(overrides: Partial<WorkFile> = {}): WorkFile {
  return {
    id: '01950000-0000-7000-8000-000000000010',
    workId: '01950000-0000-7000-8000-000000000001',
    fileName: 'cap-04.cbz',
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 1024,
    sourceSha256: 'a'.repeat(64),
    sha256: 'a'.repeat(64),
    storageKey: 'files/cap-04.cbz',
    coverKey: null,
    label: 'Cap. 4',
    title: null,
    number: 4,
    volume: null,
    sortIndex: 4,
    pageCount: 24,
    importedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    ownerId: null,
    ...overrides,
  };
}

function makeProgress(locator: Locator | null, fraction: number, completed = false): Progress {
  return {
    id: '01950000-0000-7000-8000-000000000020',
    workId: '01950000-0000-7000-8000-000000000001',
    workFileId: '01950000-0000-7000-8000-000000000010',
    locator,
    fraction,
    completed,
    lastReadAt: '2026-01-02T00:00:00.000Z',
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    deletedAt: null,
    ownerId: null,
  };
}

const cbz = makeProgress({ type: 'cbz', pageIndex: 13, total: 24 }, 0.58);
const pdf = makeProgress({ type: 'pdf', pageNumber: 14, total: 24 }, 0.58);
const epub = makeProgress({ type: 'epub', cfi: 'epubcfi(/6/2)', fraction: 0.42 }, 0.42);
const done = makeProgress({ type: 'cbz', pageIndex: 23, total: 24 }, 1, true);
const series = { fileCount: 5, workTitle: 'Crônicas da Neblina' };

describe('formatPosition', () => {
  it.each<[string, Partial<WorkFile>, Progress | null, string, string]>([
    ['a comic page', {}, cbz, 'Cap. 4 · Pág. 14 de 24', 'Cap. 4, pág. 14 de 24'],
    ['a PDF page', { format: 'pdf' }, pdf, 'Cap. 4 · Pág. 14 de 24', 'Cap. 4, pág. 14 de 24'],
    ['an EPUB', { format: 'epub' }, epub, 'Cap. 4 · 42% lido', 'Cap. 4, 42% lido'],
    ['a file without a total', { pageCount: null }, cbz, 'Cap. 4 · 58% lido', 'Cap. 4, 58% lido'],
    [
      'no page in the locator',
      {},
      makeProgress(null, 0.424),
      'Cap. 4 · 42% lido',
      'Cap. 4, 42% lido',
    ],
    ['a finished file', {}, done, 'Cap. 4 · Lido', 'Cap. 4, lido'],
    ['no progress', {}, null, 'Cap. 4', 'Cap. 4'],
    ['a file marked unread', {}, makeProgress(null, 0), 'Cap. 4', 'Cap. 4'],
  ])('describes %s', (_case, file, progress, card, history) => {
    const input = { file: makeFile(file), progress, ...series };
    expect(formatPosition({ ...input, style: 'card' })).toBe(card);
    expect(formatPosition({ ...input, style: 'history' })).toBe(history);
  });

  it.each<[string, Progress | null, string]>([
    ['the page', cbz, 'Pág. 14 de 24'],
    ['the finished mark', done, 'Lido'],
    ['nothing without progress', null, ''],
  ])('leaves out a lone label equal to the title, keeping %s', (_case, progress, expected) => {
    const input = {
      file: makeFile({ label: 'Atlas' }),
      progress,
      fileCount: 1,
      workTitle: 'Atlas',
    };
    expect(formatPosition({ ...input, style: 'card' })).toBe(expected);
    expect(formatPosition({ ...input, style: 'history' })).toBe(expected);
  });

  it('keeps the label of a lone file that differs from the title, or of a series', () => {
    const input = { progress: cbz, style: 'card' } as const;
    expect(formatPosition({ ...input, file: makeFile(), fileCount: 1, workTitle: 'Atlas' })).toBe(
      'Cap. 4 · Pág. 14 de 24',
    );
    expect(
      formatPosition({
        ...input,
        file: makeFile({ label: 'Atlas' }),
        fileCount: 2,
        workTitle: 'Atlas',
      }),
    ).toBe('Atlas · Pág. 14 de 24');
  });
});

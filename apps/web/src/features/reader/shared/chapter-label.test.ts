import { describe, expect, it } from 'vitest';
import { formatFileLabel, newId, type WorkFile } from '@estante/shared';
import { chapterLabels } from './chapter-label';

interface Numbers {
  number?: number | null;
  volume?: number | null;
  label?: string;
}

function file({ number = null, volume = null, label }: Numbers): WorkFile {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    workId: newId(),
    fileName: 'inventado.cbz',
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 1,
    sourceSha256: 'a'.repeat(64),
    sha256: 'a'.repeat(64),
    storageKey: 'files/inventado',
    coverKey: null,
    label: label ?? formatFileLabel({ volume, number, fallback: 'Arquivo inventado' }),
    title: null,
    number,
    volume,
    sortIndex: 0,
    pageCount: 10,
    importedAt: now,
  };
}

const chapters = (...numbers: number[]): WorkFile[] => numbers.map((number) => file({ number }));

const textsOf = (files: WorkFile[]): (string | undefined)[] =>
  files.map((entry) => chapterLabels(files, entry.id)?.text);

describe('chapterLabels', () => {
  it('counts over the total when every number equals its position', () => {
    const files = chapters(1, 2, 3, 4, 5);
    expect(chapterLabels(files, files[3]!.id)).toEqual({
      noun: 'chapters',
      format: 'total',
      position: 4,
      count: 5,
      label: 'Cap. 4',
      suffix: '/ 5',
      text: 'Cap. 4 / 5',
    });
  });

  it('gives the position for a series that starts at 8, on every chapter', () => {
    const files = chapters(8, 9, 10, 11, 12);
    expect(chapterLabels(files, files[4]!.id)).toEqual({
      noun: 'chapters',
      format: 'position',
      position: 5,
      count: 5,
      label: 'Cap. 12',
      suffix: '5 de 5',
      text: 'Cap. 12 \u00B7 5 de 5',
    });
    expect(textsOf(files)).toEqual([
      'Cap. 8 \u00B7 1 de 5',
      'Cap. 9 \u00B7 2 de 5',
      'Cap. 10 \u00B7 3 de 5',
      'Cap. 11 \u00B7 4 de 5',
      'Cap. 12 \u00B7 5 de 5',
    ]);
  });

  it.each([
    ['a gap', chapters(1, 2, 4)],
    ['decimals', chapters(1, 1.5, 2)],
  ])('uses one format for the whole work with %s', (_case, files) => {
    const formats = files.map((entry) => chapterLabels(files, entry.id)?.format);
    expect(formats).toEqual(['position', 'position', 'position']);
  });

  it('shows a decimal as it is', () => {
    const files = chapters(1, 1.5, 2);
    expect(chapterLabels(files, files[1]!.id)?.text).toBe('Cap. 1.5 \u00B7 2 de 3');
  });

  it('names loose volumes "volumes" and counts them by volume', () => {
    const files = [file({ volume: 1 }), file({ volume: 2 }), file({ volume: 3 })];
    expect(chapterLabels(files, files[1]!.id)).toMatchObject({
      noun: 'volumes',
      format: 'total',
      label: 'Vol. 2',
      text: 'Vol. 2 / 3',
    });
  });

  it('gives the position for loose volumes that do not start at 1', () => {
    const files = [file({ volume: 3 }), file({ volume: 4 })];
    expect(chapterLabels(files, files[0]!.id)).toMatchObject({
      noun: 'volumes',
      format: 'position',
      text: 'Vol. 3 \u00B7 1 de 2',
    });
  });

  it('counts volumes mixed with chapters as chapters, with the position', () => {
    const files = [file({ volume: 1 }), file({ number: 2 }), file({ number: 3 })];
    expect(chapterLabels(files, files[0]!.id)).toMatchObject({
      noun: 'chapters',
      format: 'position',
      text: 'Vol. 1 \u00B7 1 de 3',
    });
  });

  it('uses the label of a file without a number', () => {
    const files = [file({ number: 1 }), file({ label: 'Extra inventado' })];
    expect(textsOf(files)).toEqual(['Cap. 1 \u00B7 1 de 2', 'Extra inventado \u00B7 2 de 2']);
  });

  it('uses the labels of the files when only one of them has its own', () => {
    const files = [...chapters(1, 2), file({ number: 3, label: 'O final' })];
    expect(textsOf(files)).toEqual([
      'Cap. 1 \u00B7 1 de 3',
      'Cap. 2 \u00B7 2 de 3',
      'O final \u00B7 3 de 3',
    ]);
  });

  it('keeps only the chapter in the total format when the file also has a volume', () => {
    const files = [file({ volume: 1, number: 1 }), file({ volume: 1, number: 2 })];
    expect(chapterLabels(files, files[1]!.id)).toMatchObject({
      noun: 'chapters',
      format: 'total',
      label: 'Cap. 2',
      text: 'Cap. 2 / 2',
    });
  });

  it('keeps volume and chapter in the position format', () => {
    const files = [file({ volume: 2, number: 8 }), file({ volume: 2, number: 9 })];
    expect(chapterLabels(files, files[0]!.id)?.text).toBe('Vol. 2 \u00B7 Cap. 8 \u00B7 1 de 2');
  });

  it('shows nothing for a work with one file, or for a file outside the list', () => {
    const one = chapters(1);
    expect(chapterLabels(one, one[0]!.id)).toBeNull();
    expect(chapterLabels(chapters(1, 2), newId())).toBeNull();
    expect(chapterLabels([], newId())).toBeNull();
  });
});

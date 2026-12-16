import { describe, expect, it } from 'vitest';
import { cleanFileName, formatFileLabel } from './file-label';

describe('cleanFileName', () => {
  it.each([
    { fileName: 'One_Piece_Vol_01.cbz', expected: 'One Piece Vol 01' },
    { fileName: 'archive.v2.cbz', expected: 'archive.v2' },
    { fileName: '  my__file   name .epub  ', expected: 'my file name' },
    { fileName: 'no_extension_here', expected: 'no extension here' },
    { fileName: '.hidden_file', expected: '.hidden file' },
  ])('cleans "$fileName" -> "$expected"', ({ fileName, expected }) => {
    expect(cleanFileName(fileName)).toBe(expected);
  });
});

describe('formatFileLabel', () => {
  it.each([
    {
      label: 'formats both volume and chapter with middle dot (U+00B7)',
      input: { volume: 2, number: 15, fallback: 'Ignored' },
      expected: 'Vol. 2 \u00B7 Cap. 15',
    },
    {
      label: 'preserves decimal chapter numbers',
      input: { volume: 3, number: 12.5, fallback: 'Ignored' },
      expected: 'Vol. 3 \u00B7 Cap. 12.5',
    },
    {
      label: 'prints whole numbers without trailing .0',
      input: { volume: 3.0, number: 4.0, fallback: 'Ignored' },
      expected: 'Vol. 3 \u00B7 Cap. 4',
    },
    {
      label: 'formats chapter only',
      input: { volume: null, number: 12.5, fallback: 'Ignored' },
      expected: 'Cap. 12.5',
    },
    {
      label: 'formats volume only',
      input: { volume: 1, number: null, fallback: 'Ignored' },
      expected: 'Vol. 1',
    },
    {
      label: 'handles zero values without falling back',
      input: { volume: 0, number: 0, fallback: 'Ignored' },
      expected: 'Vol. 0 \u00B7 Cap. 0',
    },
    {
      label: 'returns fallback when both volume and number are null',
      input: { volume: null, number: null, fallback: cleanFileName('Extra_One_Shot.cbz') },
      expected: 'Extra One Shot',
    },
  ])('$label', ({ input, expected }) => {
    expect(formatFileLabel(input)).toBe(expected);
  });
});

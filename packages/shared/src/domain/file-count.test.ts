import { describe, expect, it } from 'vitest';
import { fileCountNoun, fileCountUnit, formatFileCount } from './index';

const chapter = { number: 1, volume: null };
const volume = { number: null, volume: 1 };
const both = { number: 3, volume: 1 };
const neither = { number: null, volume: null };

describe('formatFileCount', () => {
  it.each([
    ['one chapter', [chapter], '1 capítulo'],
    ['several chapters', [chapter, chapter, chapter], '3 capítulos'],
    ['one volume', [volume], '1 volume'],
    ['several volumes', [volume, volume], '2 volumes'],
    ['one file with neither', [neither], '1 arquivo'],
    ['several files with neither', [neither, neither], '2 arquivos'],
    ['a chapter and a volume', [chapter, volume], '2 arquivos'],
    ['a chapter and an unnumbered file', [chapter, neither], '2 arquivos'],
    ['a volume and an unnumbered file', [volume, neither], '2 arquivos'],
    ['both counts as a chapter', [both, chapter], '2 capítulos'],
    ['both is not only a volume', [both, volume], '2 arquivos'],
    ['no file', [], '0 arquivos'],
  ])('%s', (_case, files, expected) => {
    expect(formatFileCount(files)).toBe(expected);
  });

  it('gives the unit and its noun', () => {
    expect(fileCountUnit([chapter])).toBe('chapter');
    expect(fileCountUnit([volume])).toBe('volume');
    expect(fileCountUnit([chapter, volume])).toBe('file');
    expect(fileCountNoun('chapter', 1)).toBe('capítulo');
    expect(fileCountNoun('volume', 5)).toBe('volumes');
  });
});

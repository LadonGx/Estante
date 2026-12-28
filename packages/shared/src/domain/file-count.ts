import type { WorkFile } from '../schemas/work-file';

export type FileCountUnit = 'chapter' | 'volume' | 'file';

type CountedFile = Pick<WorkFile, 'number' | 'volume'>;

const NOUNS: Record<FileCountUnit, readonly [one: string, many: string]> = {
  chapter: ['capítulo', 'capítulos'],
  volume: ['volume', 'volumes'],
  file: ['arquivo', 'arquivos'],
};

/** Chapters when every file has a number, volumes when every file has only a volume. */
export function fileCountUnit(files: readonly CountedFile[]): FileCountUnit {
  if (files.length === 0) return 'file';
  if (files.every((file) => file.number !== null)) return 'chapter';
  if (files.every((file) => file.number === null && file.volume !== null)) return 'volume';
  return 'file';
}

export function fileCountNoun(unit: FileCountUnit, count: number): string {
  return NOUNS[unit][count === 1 ? 0 : 1];
}

/** "1 capítulo", "5 volumes", "5 arquivos". */
export function formatFileCount(files: readonly CountedFile[]): string {
  return `${files.length} ${fileCountNoun(fileCountUnit(files), files.length)}`;
}

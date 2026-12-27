import {
  defaultWorkFields,
  type Category,
  type Progress,
  type Work,
  type WorkFile,
} from '@estante/shared';
import type { NewRecord } from './base-repo';
import { progressRepo } from './progress-repo';
import { workFileRepo } from './work-file-repo';
import { workRepo } from './work-repo';

// Test helpers only: self-made data, no copyrighted works.

let counter = 0;

function nextSha(): string {
  counter += 1;
  return counter.toString(16).padStart(64, '0');
}

export function workInput(overrides: Partial<NewRecord<Work>> = {}): NewRecord<Work> {
  return {
    title: 'Test Work',
    sortTitle: 'test work',
    seriesKey: null,
    kind: 'comic',
    authors: [],
    description: null,
    genres: [],
    year: null,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
    ...overrides,
  };
}

export function workFileInput(
  workId: string,
  overrides: Partial<NewRecord<WorkFile>> = {},
): NewRecord<WorkFile> {
  const sha = nextSha();
  return {
    workId,
    fileName: 'file.cbz',
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 10,
    sourceSha256: sha,
    sha256: sha,
    storageKey: `files/${sha.slice(-8)}.cbz`,
    coverKey: `covers/${sha.slice(-8)}`,
    label: 'Cap. 1',
    title: null,
    number: null,
    volume: null,
    sortIndex: 0,
    pageCount: null,
    importedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function categoryInput(overrides: Partial<NewRecord<Category>> = {}): NewRecord<Category> {
  return { name: 'Favoritos', sortIndex: 0, ...overrides };
}

/** A work with `fileCount` files, each with a distinct `sortIndex` and file name. */
export async function createWorkWithFiles(
  fileCount: number,
  workOverrides: Partial<NewRecord<Work>> = {},
): Promise<{ work: Work; files: WorkFile[] }> {
  const work = await workRepo.create(workInput(workOverrides));
  const files: WorkFile[] = [];
  for (let index = 0; index < fileCount; index += 1) {
    files.push(
      await workFileRepo.create(
        workFileInput(work.id, {
          fileName: `chapter-${index + 1}.cbz`,
          label: `Cap. ${index + 1}`,
          number: index + 1,
          sortIndex: index + 1,
        }),
      ),
    );
  }
  const first = files[0];
  if (first && work.coverKey !== first.coverKey) {
    const updated = await workRepo.update(work.id, { coverKey: first.coverKey });
    return { work: updated, files };
  }
  return { work, files };
}

export async function requireProgress(workFileId: string): Promise<Progress> {
  const row = await progressRepo.getByWorkFileId(workFileId);
  if (!row) throw new Error(`Expected a progress row for ${workFileId}`);
  return row;
}

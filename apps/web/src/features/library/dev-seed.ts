import {
  computeSortIndex,
  defaultWorkFields,
  formatFileLabel,
  toSortTitle,
  type FileFormat,
  type WorkKind,
} from '@estante/shared';
import { workFileRepo, workRepo } from '../../data/repos';

declare global {
  interface Window {
    __estanteSeed?: (count: number) => Promise<void>;
  }
}

const KINDS: readonly WorkKind[] = ['manga', 'comic', 'book', 'document'];
const BATCH_SIZE = 50;

function formatForKind(kind: WorkKind): FileFormat {
  switch (kind) {
    case 'book':
      return 'epub';
    case 'document':
      return 'pdf';
    case 'manga':
    case 'comic':
      return 'cbz';
  }
}

function makeSyntheticHash(runPrefix: string, workIndex: number, fileIndex: number): string {
  const suffix = `${workIndex.toString(16).padStart(8, '0')}${fileIndex.toString(16).padStart(4, '0')}`;
  return `${runPrefix}${suffix}`.slice(0, 64).padEnd(64, '0');
}

export async function seedSyntheticWorks(count: number): Promise<void> {
  const total = Math.max(0, Math.floor(count));
  if (total === 0) return;

  const runPrefix = Date.now().toString(16).padStart(16, '0');
  const importedAt = new Date().toISOString();

  for (let batchStart = 0; batchStart < total; batchStart += BATCH_SIZE) {
    const batchEnd = Math.min(total, batchStart + BATCH_SIZE);

    await workRepo.inWorkTransaction(async () => {
      for (let i = batchStart; i < batchEnd; i += 1) {
        const number = i + 1;
        const kind = KINDS[i % KINDS.length] ?? 'manga';
        const format = formatForKind(kind);
        const title = `Obra de teste ${String(number).padStart(4, '0')}`;
        const isSeries = (kind === 'manga' || kind === 'comic') && i % 3 === 0;
        const fileCount = isSeries ? 2 + (i % 4) : 1;

        const work = await workRepo.create({
          title,
          sortTitle: toSortTitle(title),
          seriesKey: isSeries ? toSortTitle(title) : null,
          kind,
          authors: [],
          description: null,
          genres: [],
          year: i % 2 === 0 ? 2000 + (i % 26) : null,
          coverKey: null,
          lastReadAt: null,
          hiddenFromHistoryAt: null,
          source: { type: 'local' },
          ...defaultWorkFields(),
        });

        const existingSortIndexes: number[] = [];
        for (let fileIndex = 0; fileIndex < fileCount; fileIndex += 1) {
          const chapterNumber = isSeries ? fileIndex + 1 : null;
          const fileName = isSeries
            ? `obra-${String(number).padStart(4, '0')}-cap-${String(fileIndex + 1).padStart(2, '0')}.${format}`
            : `obra-${String(number).padStart(4, '0')}.${format}`;
          const sortIndex = computeSortIndex({
            number: chapterNumber,
            volume: null,
            existingSortIndexes,
          });
          existingSortIndexes.push(sortIndex);
          const hash = makeSyntheticHash(runPrefix, i, fileIndex);

          await workFileRepo.create({
            workId: work.id,
            fileName,
            format,
            originalFormat: format,
            sizeBytes: 1024,
            sourceSha256: hash,
            sha256: hash,
            storageKey: `dev-seed/${work.id}-${fileIndex}.${format}`,
            coverKey: null,
            label: formatFileLabel({
              volume: null,
              number: chapterNumber,
              fallback: title,
            }),
            title: null,
            number: chapterNumber,
            volume: null,
            sortIndex,
            pageCount: format === 'epub' ? null : 24,
            importedAt,
          });
        }
      }
    });
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__estanteSeed = seedSyntheticWorks;
}

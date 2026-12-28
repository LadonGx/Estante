import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbForTests } from '../db';
import { workFileInput, workInput } from './test-fixtures';
import { workFileRepo } from './work-file-repo';
import { workRepo } from './work-repo';

beforeEach(async () => {
  await resetDbForTests();
});

async function seriesWith(seriesKey: string | null, format: 'cbz' | 'epub' | 'pdf') {
  const work = await workRepo.create(workInput({ seriesKey }));
  const file = await workFileRepo.create(workFileInput(work.id, { format }));
  return { work, file };
}

describe('workRepo.listComicSeriesKeys', () => {
  it('holds the series of the active works with an active .cbz, a mixed one included', async () => {
    await seriesWith('neblina', 'cbz');
    const mixed = await seriesWith('horizonte de cobre', 'epub');
    await workFileRepo.create(workFileInput(mixed.work.id, { format: 'cbz' }));
    await seriesWith('cartas do mar interior', 'epub');
    await seriesWith('valkiria de ferro', 'pdf');
    await seriesWith(null, 'cbz');

    expect([...(await workRepo.listComicSeriesKeys())].sort()).toEqual([
      'horizonte de cobre',
      'neblina',
    ]);
  });

  it('leaves out deleted works and deleted files', async () => {
    const deleted = await seriesWith('neblina', 'cbz');
    await workRepo.softDeleteWork(deleted.work.id);
    const bookLeft = await seriesWith('horizonte de cobre', 'cbz');
    await workFileRepo.create(workFileInput(bookLeft.work.id, { format: 'epub' }));
    await workRepo.softDeleteFiles([bookLeft.file.id]);

    expect(await workRepo.listComicSeriesKeys()).toEqual(new Set());
  });
});

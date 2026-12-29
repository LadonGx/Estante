import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workSchema, type Work, type WorkFile } from '@estante/shared';
import { FEEDBACK_LABELS, METADATA_LABELS } from '../../constants/labels';
import { resetDbForTests } from '../../data/db';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { putFileInWorker } from '../../data/file-store/put-file';
import { workFileRepo, workRepo } from '../../data/repos';
import { createWorkWithFiles, workFileInput, workInput } from '../../data/repos/test-fixtures';
import { createToastStore, type ToastItem } from '../../ui/toast-store';
import { makeThumbnail } from '../import/cover';
import type { MetadataCandidate } from './anilist-mapping';
import { applyMetadataWithFeedback, buildMetadataPatch } from './apply-metadata';

vi.mock('../../data/file-store/put-file', () => ({ putFileInWorker: vi.fn() }));
vi.mock('../import/cover', () => ({ makeThumbnail: vi.fn() }));

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<unknown>>();
let store: MemoryFileStore;

function imageResponse(type = 'image/jpeg', ok = true) {
  return {
    ok,
    status: ok ? 200 : 404,
    blob: () => Promise.resolve(new Blob(['source'], { type })),
  };
}

function quotaError(): Error {
  const error = new Error('full');
  error.name = 'QuotaExceededError';
  return error;
}

beforeEach(async () => {
  await resetDbForTests();
  OLD_COVER = `covers/work-old-${crypto.randomUUID()}`;
  store = new MemoryFileStore();
  setFileStore(store);
  fetchMock.mockReset().mockResolvedValue(imageResponse());
  vi.stubGlobal('fetch', fetchMock);
  vi.mocked(makeThumbnail)
    .mockReset()
    .mockResolvedValue(new Blob(['thumb'], { type: 'image/webp' }));
  vi.mocked(putFileInWorker)
    .mockReset()
    .mockImplementation((key, data) => store.put(key, data));
});

afterEach(() => {
  setFileStore(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CANDIDATE: MetadataCandidate = {
  anilistId: 101,
  malId: 202,
  title: 'Valkíria de Ferro',
  altTitles: ['Tetsu no Valkyria'],
  authors: ['Autora Inventada'],
  year: 2019,
  status: 'ongoing',
  genres: ['Action'],
  themes: ['War'],
  description: 'Synopsis from the source.',
  coverUrl: 'https://s4.anilist.co/invented/101.jpg',
};

const OTHER: MetadataCandidate = {
  ...CANDIDATE,
  anilistId: 909,
  malId: 808,
  authors: ['Outro Autor'],
  genres: ['Drama'],
  description: 'Another synopsis.',
  coverUrl: 'https://s4.anilist.co/invented/909.jpg',
};

/** A source that knows nothing but the id. */
const BARE: MetadataCandidate = {
  anilistId: 303,
  malId: null,
  title: 'Cartas do Mar Interior',
  altTitles: [],
  authors: [],
  year: null,
  status: null,
  genres: [],
  themes: [],
  description: null,
  coverUrl: null,
};

/** A real toast store without timers: replacement and `onClose` behave as in the app. */
function createToast() {
  const toasts = createToastStore();
  const find = (key: string): ToastItem | undefined =>
    toasts.getSnapshot().items.find((item) => item.key === key);
  const require = (key: string): ToastItem => {
    const item = find(key);
    if (!item) throw new Error(`No toast ${key}`);
    return item;
  };
  return {
    context: { show: toasts.show, dismiss: toasts.dismiss },
    find,
    require,
    count: () => toasts.getSnapshot().items.length,
    act: (key: string) => toasts.runAction(require(key).id),
    close: (key: string) => toasts.close(require(key).id),
  };
}

const appliedKey = (id: string) => `work-metadata:${id}`;
const applyFailedKey = (id: string) => `work-metadata-apply-failed:${id}`;
const undoFailedKey = (id: string) => `work-metadata-undo-failed:${id}`;

/** Lets the writes and blob deletes that nobody awaits (undo, clean-up) finish. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 15; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

interface Seeded {
  work: Work;
  files: WorkFile[];
  fileBlobs: string[];
}

// Unique per test, like a real key: toasts left open by one test still hold theirs.
let OLD_COVER = '';

async function seed(overrides: Parameters<typeof createWorkWithFiles>[1] = {}): Promise<Seeded> {
  const { work, files } = await createWorkWithFiles(2, {
    title: 'Valkíria de Ferro #03',
    sortTitle: 'valkíria de ferro #03',
    seriesKey: 'valkiria de ferro',
    kind: 'manga',
    authors: ['Do Arquivo'],
    genres: ['Adventure'],
    year: 2001,
    description: 'Written by hand.',
    ...overrides,
  });
  const fileBlobs: string[] = [];
  for (const file of files) {
    for (const key of [file.storageKey, file.coverKey!]) {
      await store.put(key, new Blob(['data']));
      fileBlobs.push(key);
    }
  }
  if (work.customCoverKey !== null) await store.put(work.customCoverKey, new Blob(['old']));
  return { work, files, fileBlobs };
}

async function row(id: string): Promise<Work> {
  const work = await workRepo.get(id, { includeDeleted: true });
  if (!work) throw new Error(`No work ${id}`);
  return work;
}

/** The blobs that are not the files or their covers. */
function extraBlobs({ fileBlobs }: Seeded): string[] {
  return store
    .keys()
    .filter((key) => !fileBlobs.includes(key))
    .sort();
}

function withoutUpdatedAt(work: Work): Partial<Work> {
  const rest: Partial<Work> = { ...work };
  delete rest.updatedAt;
  return rest;
}

async function apply(
  seeded: Seeded,
  toast: ReturnType<typeof createToast>,
  candidate: MetadataCandidate = CANDIDATE,
  swapCover = true,
): Promise<boolean> {
  const applied = await applyMetadataWithFeedback({
    workId: seeded.work.id,
    candidate,
    swapCover,
    toast: toast.context,
  });
  await settle();
  return applied;
}

async function undo(seeded: Seeded, toast: ReturnType<typeof createToast>): Promise<void> {
  toast.act(appliedKey(seeded.work.id));
  await settle();
}

async function closeToast(key: string, toast: ReturnType<typeof createToast>): Promise<void> {
  toast.close(key);
  await settle();
}

describe('buildMetadataPatch', () => {
  const NOW = '2026-05-05T10:00:00.000Z';
  const EARLIER = '2026-01-01T00:00:00.000Z';

  const first: Work = workSchema.parse({
    ...workInput({
      title: 'Meu Título',
      sortTitle: 'meu título',
      seriesKey: 'meu titulo',
      kind: 'comic',
      coverKey: 'covers/first-file',
      authors: ['Antes'],
      genres: ['Before'],
      year: 1999,
      description: 'Before.',
      status: 'hiatus',
      themes: ['Old theme'],
      altTitles: ['Old title'],
      externalIds: { anilist: null, mal: 5 },
    }),
    id: '019f0000-0000-7000-8000-000000000001',
    createdAt: EARLIER,
    updatedAt: EARLIER,
    deletedAt: null,
    ownerId: null,
  });
  const second: Work = {
    ...first,
    externalIds: { anilist: 909, mal: 808 },
    metadataSource: { provider: 'anilist', language: 'en', fetchedAt: EARLIER },
  };
  const source = { provider: 'anilist', language: 'en', fetchedAt: NOW };

  // Field, then: first search (source has it, lacks it), second search (has it, lacks it).
  const table: [keyof Work, unknown, unknown, unknown, unknown][] = [
    [
      'externalIds',
      { anilist: 101, mal: 202 },
      { anilist: 303, mal: null },
      { anilist: 101, mal: 202 },
      { anilist: 303, mal: null },
    ],
    ['altTitles', ['Tetsu no Valkyria'], [], ['Tetsu no Valkyria'], []],
    ['themes', ['War'], [], ['War'], []],
    ['status', 'ongoing', null, 'ongoing', null],
    ['authors', ['Autora Inventada'], ['Antes'], ['Autora Inventada'], []],
    ['genres', ['Action'], ['Before'], ['Action'], []],
    ['year', 2019, 1999, 2019, null],
    ['description', 'Synopsis from the source.', 'Before.', 'Synopsis from the source.', 'Before.'],
    ['metadataSource', source, source, source, source],
  ];

  const cases = [
    { name: 'first search, source has it', current: first, candidate: CANDIDATE, column: 1 },
    { name: 'first search, source lacks it', current: first, candidate: BARE, column: 2 },
    { name: 'second search, source has it', current: second, candidate: CANDIDATE, column: 3 },
    { name: 'second search, source lacks it', current: second, candidate: BARE, column: 4 },
  ];

  describe.each(cases)('$name', ({ current, candidate, column }) => {
    const patch = buildMetadataPatch(current, candidate, null, NOW);

    it.each(table)('%s', (...cells) => {
      expect(patch[cells[0] as keyof typeof patch]).toEqual(cells[column]);
    });

    it('gives a valid work and never names the title, series, kind or file cover', () => {
      expect(() => workSchema.parse({ ...current, ...patch })).not.toThrow();
      for (const field of ['title', 'sortTitle', 'seriesKey', 'kind', 'coverKey']) {
        expect(patch).not.toHaveProperty(field);
      }
    });
  });

  it('takes the new cover when one was saved', () => {
    const current = { ...second, customCoverKey: OLD_COVER };
    expect(buildMetadataPatch(current, CANDIDATE, 'covers/work-new', NOW).customCoverKey).toBe(
      'covers/work-new',
    );
  });

  it('without a new cover, keeps it for the same work or a first search and drops it for another', () => {
    const chosen = { customCoverKey: OLD_COVER };
    const keyFor = (current: Work) =>
      buildMetadataPatch({ ...current, ...chosen }, CANDIDATE, null, NOW).customCoverKey;

    expect(keyFor(first)).toBe(OLD_COVER);
    expect(keyFor({ ...second, externalIds: { anilist: 101, mal: null } })).toBe(OLD_COVER);
    expect(keyFor(second)).toBeNull();
  });
});

describe('applying', () => {
  it('writes the data, keeps title and series, and later chapters still find the work', async () => {
    const seeded = await seed();
    const toast = createToast();

    await expect(apply(seeded, toast, CANDIDATE, false)).resolves.toBe(true);

    const stored = await row(seeded.work.id);
    expect(stored).toMatchObject({
      authors: ['Autora Inventada'],
      description: 'Synopsis from the source.',
      externalIds: { anilist: 101, mal: 202 },
      metadataSource: { provider: 'anilist', language: 'en' },
      title: seeded.work.title,
      sortTitle: seeded.work.sortTitle,
      seriesKey: seeded.work.seriesKey,
      kind: seeded.work.kind,
      coverKey: seeded.work.coverKey,
    });
    expect((await workRepo.listBySeriesKey('valkiria de ferro')).map((work) => work.id)).toEqual([
      seeded.work.id,
    ]);
    const item = toast.require(appliedKey(seeded.work.id));
    expect(item).toMatchObject({ tone: 'success', message: METADATA_LABELS.applied });
    expect(item.action?.label).toBe(FEEDBACK_LABELS.undo);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(extraBlobs(seeded)).toEqual([]);
  });

  it('downloads the cover without credentials or referrer and saves the thumbnail', async () => {
    const seeded = await seed();

    await apply(seeded, createToast());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(CANDIDATE.coverUrl, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      mode: 'cors',
      signal: expect.any(AbortSignal),
    });
    const key = (await row(seeded.work.id)).customCoverKey!;
    expect(key).toMatch(/^covers\/work-.+/);
    expect(extraBlobs(seeded)).toEqual([key]);
    expect(await (await store.get(key)).text()).toBe('thumb');
  });

  it('writes a new key each time', async () => {
    const seeded = await seed();
    const toast = createToast();

    await apply(seeded, toast);
    const firstKey = (await row(seeded.work.id)).customCoverKey;
    await apply(seeded, toast);

    expect((await row(seeded.work.id)).customCoverKey).not.toBe(firstKey);
  });

  it('keeps a change made to the work while the cover was downloading', async () => {
    const seeded = await seed();
    fetchMock.mockImplementation(async () => {
      await workRepo.update(seeded.work.id, { description: 'Typed during the download.' });
      return imageResponse();
    });

    await apply(seeded, createToast(), { ...CANDIDATE, description: null });

    expect((await row(seeded.work.id)).description).toBe('Typed during the download.');
  });
});

describe('undo and the cover blobs', () => {
  it.each([
    ['without a previous custom cover', false],
    ['with a previous custom cover', true],
  ])('restores every field and the cover %s', async (_name, chosen) => {
    // Read here: the key only exists once the test started.
    const customCoverKey = chosen ? OLD_COVER : null;
    const seeded = await seed({ customCoverKey });
    const before = await row(seeded.work.id);
    const toast = createToast();
    await apply(seeded, toast);

    await undo(seeded, toast);

    expect(withoutUpdatedAt(await row(seeded.work.id))).toEqual(withoutUpdatedAt(before));
    expect(extraBlobs(seeded)).toEqual(customCoverKey === null ? [] : [OLD_COVER]);
    expect(toast.count()).toBe(0);
  });

  it('keeps the old blob until the toast leaves, then deletes only that one', async () => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    await apply(seeded, toast);
    const newKey = (await row(seeded.work.id)).customCoverKey!;
    expect(extraBlobs(seeded)).toEqual([OLD_COVER, newKey].sort());

    await closeToast(appliedKey(seeded.work.id), toast);

    expect(extraBlobs(seeded)).toEqual([newKey]);
  });

  it('with the switch off on the same AniList work, leaves the cover alone', async () => {
    const seeded = await seed({
      customCoverKey: OLD_COVER,
      externalIds: { anilist: 101, mal: null },
    });
    const toast = createToast();

    await apply(seeded, toast, CANDIDATE, false);
    await closeToast(appliedKey(seeded.work.id), toast);

    expect((await row(seeded.work.id)).customCoverKey).toBe(OLD_COVER);
    expect(extraBlobs(seeded)).toEqual([OLD_COVER]);
  });

  describe('with the switch off on another AniList work', () => {
    const otherWork = () =>
      seed({ customCoverKey: OLD_COVER, externalIds: { anilist: 909, mal: null } });

    it('goes back to the file cover and deletes the old blob when the toast leaves', async () => {
      const seeded = await otherWork();
      const toast = createToast();

      await apply(seeded, toast, CANDIDATE, false);
      expect((await row(seeded.work.id)).customCoverKey).toBeNull();
      expect(extraBlobs(seeded)).toEqual([OLD_COVER]);

      await closeToast(appliedKey(seeded.work.id), toast);
      expect(extraBlobs(seeded)).toEqual([]);
    });

    it('brings the old cover back on undo', async () => {
      const seeded = await otherWork();
      const toast = createToast();
      await apply(seeded, toast, CANDIDATE, false);

      await undo(seeded, toast);

      expect((await row(seeded.work.id)).customCoverKey).toBe(OLD_COVER);
      expect(extraBlobs(seeded)).toEqual([OLD_COVER]);
    });

    it('does the same when the candidate has no cover, and says the cover was not changed', async () => {
      const seeded = await otherWork();
      const toast = createToast();

      await apply(seeded, toast, BARE);

      expect((await row(seeded.work.id)).customCoverKey).toBeNull();
      expect(toast.require(appliedKey(seeded.work.id)).message).toBe(
        METADATA_LABELS.appliedWithoutCover,
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});

describe('a cover that fails', () => {
  const failures: [string, () => void][] = [
    ['the download', () => fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))],
    [
      'a response that is not ok',
      () => fetchMock.mockResolvedValue(imageResponse(undefined, false)),
    ],
    [
      'a response that is not an image',
      () => fetchMock.mockResolvedValue(imageResponse('text/html')),
    ],
    ['a thumbnail that cannot be made', () => vi.mocked(makeThumbnail).mockResolvedValue(null)],
    ['a thumbnail that throws', () => vi.mocked(makeThumbnail).mockRejectedValue(new Error('no'))],
    [
      'a write that stops half way',
      () =>
        vi.mocked(putFileInWorker).mockImplementation(async (key) => {
          await store.put(key, new Blob(['half']));
          throw new Error('stopped');
        }),
    ],
  ];

  it.each(failures)('%s: applies the rest, says so and leaves no blob', async (_name, breakIt) => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const before = await row(seeded.work.id);
    const toast = createToast();
    breakIt();

    await expect(apply(seeded, toast)).resolves.toBe(true);

    const stored = await row(seeded.work.id);
    expect(stored.authors).toEqual(CANDIDATE.authors);
    expect(stored.customCoverKey).toBe(OLD_COVER);
    expect(extraBlobs(seeded)).toEqual([OLD_COVER]);
    const item = toast.require(appliedKey(seeded.work.id));
    expect(item.message).toBe(METADATA_LABELS.appliedWithoutCover);
    expect(item.description).toBeUndefined();

    await undo(seeded, toast);
    expect(withoutUpdatedAt(await row(seeded.work.id))).toEqual(withoutUpdatedAt(before));
    expect(extraBlobs(seeded)).toEqual([OLD_COVER]);
  });

  it('on another AniList work, drops the wrong cover too', async () => {
    const seeded = await seed({
      customCoverKey: OLD_COVER,
      externalIds: { anilist: 909, mal: null },
    });
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const toast = createToast();

    await apply(seeded, toast);
    await closeToast(appliedKey(seeded.work.id), toast);

    expect((await row(seeded.work.id)).customCoverKey).toBeNull();
    expect(extraBlobs(seeded)).toEqual([]);
  });

  it('says when the device is out of space', async () => {
    const seeded = await seed();
    vi.mocked(putFileInWorker).mockRejectedValue(quotaError());
    const toast = createToast();

    await apply(seeded, toast);

    expect(toast.require(appliedKey(seeded.work.id)).description).toBe(FEEDBACK_LABELS.noSpace);
  });

  const abortError = (signal: AbortSignal) =>
    new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });

  const hangs: [string, () => void][] = [
    ['the response', () => fetchMock.mockImplementation((_url, init) => abortError(init.signal!))],
    [
      'the body',
      () =>
        fetchMock.mockImplementation((_url, init) =>
          Promise.resolve({ ok: true, status: 200, blob: () => abortError(init.signal!) }),
        ),
    ],
  ];

  it.each(hangs)('gives up after 10 s when %s never arrives', async (_name, hang) => {
    const seeded = await seed();
    const toast = createToast();
    hang();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const applying = applyMetadataWithFeedback({
      workId: seeded.work.id,
      candidate: CANDIDATE,
      swapCover: true,
      toast: toast.context,
    });
    const signal = fetchMock.mock.calls[0]![1].signal!;
    await vi.advanceTimersByTimeAsync(9_999);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
    vi.useRealTimers();

    await expect(applying).resolves.toBe(true);
    expect(toast.require(appliedKey(seeded.work.id)).message).toBe(
      METADATA_LABELS.appliedWithoutCover,
    );
    expect(extraBlobs(seeded)).toEqual([]);
  });
});

describe('a write of the work that fails', () => {
  it('changes nothing, deletes the new blob and keeps the earlier undo', async () => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    await apply(seeded, toast);
    const before = await row(seeded.work.id);
    const blobs = extraBlobs(seeded);
    vi.spyOn(workRepo, 'updateFromCurrent').mockRejectedValueOnce(quotaError());

    await expect(apply(seeded, toast, OTHER)).resolves.toBe(false);

    expect(await row(seeded.work.id)).toEqual(before);
    expect(extraBlobs(seeded)).toEqual(blobs);
    expect(toast.require(applyFailedKey(seeded.work.id))).toMatchObject({
      tone: 'error',
      message: FEEDBACK_LABELS.applyMetadataFailed,
      description: FEEDBACK_LABELS.noSpace,
    });
    await undo(seeded, toast);
    expect((await row(seeded.work.id)).customCoverKey).toBe(OLD_COVER);
  });

  it('closes the error once a later apply works', async () => {
    const seeded = await seed();
    const toast = createToast();
    vi.spyOn(workRepo, 'updateFromCurrent').mockRejectedValueOnce(new Error('no'));
    await apply(seeded, toast);

    await apply(seeded, toast);

    expect(toast.find(applyFailedKey(seeded.work.id))).toBeUndefined();
    expect(toast.count()).toBe(1);
  });

  it('returns false when the work was deleted during the download', async () => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    fetchMock.mockImplementation(async () => {
      await workRepo.softDeleteWork(seeded.work.id);
      return imageResponse();
    });

    await expect(apply(seeded, toast)).resolves.toBe(false);

    expect((await row(seeded.work.id)).authors).toEqual(['Do Arquivo']);
    expect(store.keys()).toEqual([]);
    expect(toast.require(applyFailedKey(seeded.work.id)).message).toBe(
      FEEDBACK_LABELS.applyMetadataFailed,
    );
  });
});

describe('two applies in a row', () => {
  it('closes the first toast and undoes only the second', async () => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    await apply(seeded, toast);
    const afterFirst = await row(seeded.work.id);

    await apply(seeded, toast, OTHER);
    expect(toast.count()).toBe(1);
    expect(store.has(OLD_COVER)).toBe(false);
    expect(store.has(afterFirst.customCoverKey!)).toBe(true);

    await undo(seeded, toast);

    expect(withoutUpdatedAt(await row(seeded.work.id))).toEqual(withoutUpdatedAt(afterFirst));
    expect(extraBlobs(seeded)).toEqual([afterFirst.customCoverKey]);
  });

  it('keeps the first cover when the second apply did not change it', async () => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    await apply(seeded, toast);
    const firstKey = (await row(seeded.work.id)).customCoverKey!;

    await apply(seeded, toast, CANDIDATE, false);
    await undo(seeded, toast);

    expect((await row(seeded.work.id)).customCoverKey).toBe(firstKey);
    expect(extraBlobs(seeded)).toEqual([firstKey]);
  });

  it('keeps the original cover while the second "Desfazer" can bring it back', async () => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    await apply(seeded, toast, CANDIDATE, false);

    await apply(seeded, toast);
    expect(store.has(OLD_COVER)).toBe(true);
    await undo(seeded, toast);

    expect((await row(seeded.work.id)).customCoverKey).toBe(OLD_COVER);
    expect(extraBlobs(seeded)).toEqual([OLD_COVER]);
  });
});

describe('what changed after the apply', () => {
  it('is left alone by "Desfazer", and the rest goes back', async () => {
    const seeded = await seed();
    const toast = createToast();
    await apply(seeded, toast, CANDIDATE, false);
    await workRepo.update(seeded.work.id, { description: 'Edited after.', genres: [] });

    await undo(seeded, toast);

    expect(await row(seeded.work.id)).toMatchObject({
      description: 'Edited after.',
      genres: [],
      authors: ['Do Arquivo'],
      year: 2001,
      status: null,
      themes: [],
      altTitles: [],
      externalIds: { anilist: null, mal: null },
      metadataSource: null,
    });
  });

  it('moves metadataSource and externalIds back together or not at all', async () => {
    const seeded = await seed();
    const toast = createToast();
    await apply(seeded, toast, CANDIDATE, false);
    const applied = await row(seeded.work.id);
    await workRepo.update(seeded.work.id, { externalIds: { anilist: 1, mal: 1 } });

    await undo(seeded, toast);

    const stored = await row(seeded.work.id);
    expect(stored.metadataSource).toEqual(applied.metadataSource);
    expect(stored.externalIds).toEqual({ anilist: 1, mal: 1 });
    expect(stored.authors).toEqual(['Do Arquivo']);
  });

  it('includes the cover: the newer one stays and only the replaced blob goes', async () => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    await apply(seeded, toast);
    const applied = (await row(seeded.work.id)).customCoverKey!;
    await store.put('covers/work-later', new Blob(['later']));
    await workRepo.update(seeded.work.id, { customCoverKey: 'covers/work-later' });

    await undo(seeded, toast);

    expect((await row(seeded.work.id)).customCoverKey).toBe('covers/work-later');
    // Whoever replaced the applied cover owns it now: only the one this apply replaced goes.
    expect(extraBlobs(seeded)).toEqual([applied, 'covers/work-later'].sort());
    expect(store.has(OLD_COVER)).toBe(false);
  });
});

describe('the same work open in a second tab', () => {
  type Toast = ReturnType<typeof createToast>;

  it('leaves everything to a later search, also the values that match, and says so', async () => {
    const seeded = await seed({
      customCoverKey: OLD_COVER,
      externalIds: { anilist: 55, mal: null },
      metadataSource: {
        provider: 'anilist',
        language: 'en',
        fetchedAt: '2026-01-01T00:00:00.000Z',
      },
      year: 1990,
    });
    const toast = createToast();
    await apply(seeded, toast, CANDIDATE, false);
    const mine = await row(seeded.work.id);
    expect(mine.customCoverKey).toBeNull();
    // Tab 2 applies a third work, with the same year and status, and without a cover too.
    await workRepo.update(seeded.work.id, {
      externalIds: { anilist: 303, mal: null },
      metadataSource: {
        provider: 'anilist',
        language: 'en',
        fetchedAt: '2099-01-01T00:00:00.000Z',
      },
    });
    const later = await row(seeded.work.id);

    await undo(seeded, toast);

    expect(await row(seeded.work.id)).toEqual(later);
    const said = toast.require(undoFailedKey(seeded.work.id));
    expect(said.message).toBe(FEEDBACK_LABELS.undoFailed);
    expect(said.action).toBeUndefined();
    expect(extraBlobs(seeded)).toEqual([]);
  });

  it('leaves everything to a later apply made within the same millisecond', async () => {
    const seeded = await seed();
    const [tabOne, tabTwo] = [createToast(), createToast()];
    vi.useFakeTimers({ toFake: ['Date'] });
    await apply(seeded, tabOne, CANDIDATE, false);
    await apply(seeded, tabTwo, OTHER, false);
    const later = await row(seeded.work.id);

    await undo(seeded, tabOne);

    expect(await row(seeded.work.id)).toEqual(later);
    expect(tabOne.require(undoFailedKey(seeded.work.id)).message).toBe(FEEDBACK_LABELS.undoFailed);
  });

  /** What tab 2 does: a write and a blob this tab holds nothing for. */
  async function tabTwoWrites(seeded: Seeded, key: string | null): Promise<void> {
    if (key !== null) await store.put(key, new Blob(['tab 2']));
    await workRepo.update(seeded.work.id, { customCoverKey: key });
  }

  const secondKey = () => `covers/work-tab2-${crypto.randomUUID()}`;

  const endings: [string, (seeded: Seeded, toast: Toast) => Promise<void>][] = [
    ['the toast closes', (seeded, toast) => closeToast(appliedKey(seeded.work.id), toast)],
    ['its "Desfazer"', (seeded, toast) => undo(seeded, toast)],
    [
      'the error of its undo closes',
      async (seeded, toast) => {
        vi.spyOn(workRepo, 'updateFromCurrent').mockRejectedValueOnce(new Error('no'));
        await undo(seeded, toast);
        await closeToast(undoFailedKey(seeded.work.id), toast);
      },
    ],
  ];

  it.each(endings)(
    'keeps the cover that tab 2 replaced and may bring back, after %s',
    async (_name, end) => {
      const seeded = await seed({ customCoverKey: OLD_COVER });
      const toast = createToast();
      await apply(seeded, toast);
      const first = (await row(seeded.work.id)).customCoverKey!;
      const second = secondKey();
      await tabTwoWrites(seeded, second);

      await end(seeded, toast);

      expect((await row(seeded.work.id)).customCoverKey).toBe(second);
      expect(extraBlobs(seeded)).toEqual([first, second].sort());
    },
  );

  it.each(endings)('keeps a cover this tab never replaced, after %s', async (_name, end) => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    await apply(seeded, toast, CANDIDATE, false);
    const second = secondKey();
    await tabTwoWrites(seeded, second);

    await end(seeded, toast);

    expect(extraBlobs(seeded)).toEqual([OLD_COVER, second].sort());
  });

  it('keeps the new cover when tab 2 removed it and the undo finds nothing to bring back', async () => {
    const seeded = await seed();
    const toast = createToast();
    await apply(seeded, toast);
    const first = (await row(seeded.work.id)).customCoverKey!;
    await tabTwoWrites(seeded, null);

    await undo(seeded, toast);

    expect(extraBlobs(seeded)).toEqual([first]);
  });
});

describe('an undo that fails', () => {
  async function failedUndo() {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    await apply(seeded, toast);
    const newKey = (await row(seeded.work.id)).customCoverKey!;
    vi.spyOn(workRepo, 'updateFromCurrent').mockRejectedValueOnce(quotaError());
    await undo(seeded, toast);
    return { seeded, toast, newKey };
  }

  it('says so, offers to retry and deletes no blob', async () => {
    const { seeded, toast, newKey } = await failedUndo();

    const item = toast.require(undoFailedKey(seeded.work.id));
    expect(item).toMatchObject({
      tone: 'error',
      message: FEEDBACK_LABELS.undoFailed,
      description: FEEDBACK_LABELS.noSpace,
    });
    expect(item.action?.label).toBe(FEEDBACK_LABELS.retry);
    expect(extraBlobs(seeded)).toEqual([OLD_COVER, newKey].sort());
  });

  it('restores on retry', async () => {
    const { seeded, toast } = await failedUndo();

    toast.act(undoFailedKey(seeded.work.id));
    await settle();

    expect((await row(seeded.work.id)).customCoverKey).toBe(OLD_COVER);
    expect(extraBlobs(seeded)).toEqual([OLD_COVER]);
    expect(toast.count()).toBe(0);
  });

  it('deletes the old blob when closed without a retry', async () => {
    const { seeded, toast, newKey } = await failedUndo();

    await closeToast(undoFailedKey(seeded.work.id), toast);

    expect(extraBlobs(seeded)).toEqual([newKey]);
  });

  it('is closed, with its blob cleaned up, by a later apply', async () => {
    const { seeded, toast, newKey } = await failedUndo();

    await apply(seeded, toast, CANDIDATE, false);

    expect(toast.find(undoFailedKey(seeded.work.id))).toBeUndefined();
    expect(extraBlobs(seeded)).toEqual([newKey]);
  });
});

describe('a work deleted while the toast is open', () => {
  it('leaves no blob once the toast closes', async () => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    await apply(seeded, toast);
    await workRepo.softDeleteWork(seeded.work.id);

    await closeToast(appliedKey(seeded.work.id), toast);

    expect(store.keys()).toEqual([]);
  });

  it('fails the undo and leaves no blob once that error closes', async () => {
    const seeded = await seed({ customCoverKey: OLD_COVER });
    const toast = createToast();
    await apply(seeded, toast);
    await workRepo.softDeleteWork(seeded.work.id);

    await undo(seeded, toast);
    expect(toast.require(undoFailedKey(seeded.work.id)).message).toBe(FEEDBACK_LABELS.undoFailed);
    expect(store.keys()).toEqual([OLD_COVER]);

    await closeToast(undoFailedKey(seeded.work.id), toast);
    expect(store.keys()).toEqual([]);
  });
});

describe('the cover from the source', () => {
  it('survives importing, moving and deleting files, the first one included', async () => {
    const seeded = await seed();
    const toast = createToast();
    await apply(seeded, toast);
    await closeToast(appliedKey(seeded.work.id), toast);
    const key = (await row(seeded.work.id)).customCoverKey!;
    const target = await workRepo.create(workInput({ title: 'Horizonte de Cobre' }));

    await workRepo.inWorkTransaction(async () => {
      const added = await workFileRepo.create(workFileInput(seeded.work.id, { sortIndex: 0 }));
      await workRepo.update(seeded.work.id, { coverKey: added.coverKey });
    });
    await workRepo.moveFilesToWork([seeded.files[1]!.id], target.id);
    const [newFirst] = (await workFileRepo.listByWork(seeded.work.id)).sort(
      (a, b) => a.sortIndex - b.sortIndex,
    );
    await workRepo.softDeleteFiles([newFirst!.id]);

    expect((await row(seeded.work.id)).customCoverKey).toBe(key);
    expect(store.has(key)).toBe(true);
  });
});

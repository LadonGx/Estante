import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { WorkFile } from '@estante/shared';
import { createHash } from 'node:crypto';
import type { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readerPath, workPath } from '../../../app/routes';
import { renderApp, renderAppNow } from '../../../app/test-utils';
import {
  DESKTOP_QUERY,
  LANDSCAPE_QUERY,
  PHONE_LANDSCAPE_QUERY,
  READER_DESKTOP_QUERY,
} from '../../../app/use-media-query';
import {
  FEEDBACK_LABELS,
  READER_CONTROLS_LABELS,
  READER_CONTROLS_SHORTCUTS,
  READER_ERROR_LABELS,
  READER_LABELS,
  READER_OPTIONS_LABELS,
  REIMPORT_LABELS,
} from '../../../constants/labels';
import { resetDbForTests } from '../../../data/db';
import { setFileStore } from '../../../data/file-store';
import { MemoryFileStore } from '../../../data/file-store/memory-file-store';
import {
  progressRepo,
  readerSettingsRepo,
  workFileRepo,
  workRepo,
  type ReaderSettingsValues,
} from '../../../data/repos';
import { createWorkWithFiles, workFileInput } from '../../../data/repos/test-fixtures';
import { setReimportDepsForTests } from '../../import/reimport-file';
import { fakeImage, makeZip } from '../../import/test-helpers';
import { createInProcessWorkerPort } from '../../import/test-port';
import { estimateDefaultPageHeight } from './long-strip-metrics';
import { loadImage } from './paged-test-utils';
import styles from './visual-reader.module.css';

type Router = ReturnType<typeof createMemoryRouter>;
type VisualSettings = ReaderSettingsValues['visual'];

// ---------------------------------------------------------------------------------------------
// Environment: object URLs, scrolling, rAF and the Fullscreen API do not exist in jsdom.
// ---------------------------------------------------------------------------------------------

const originalScrollTo = window.scrollTo;
const originalRaf = window.requestAnimationFrame;
const originalCancelRaf = window.cancelAnimationFrame;
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

function mockReaderViewport(queries: ReadonlySet<string>): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: queries.has(query),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

let store: MemoryFileStore;
let scrollToSpy: ReturnType<typeof vi.fn>;
let rafCallbacks: Map<number, FrameRequestCallback>;
let nextRafId: number;

function flushRaf(): void {
  const pending = Array.from(rafCallbacks.values());
  rafCallbacks.clear();
  for (const callback of pending) callback(16);
}

function setWindowMetrics(opts: { scrollY?: number; scrollHeight?: number }): void {
  if (opts.scrollY !== undefined) {
    Object.defineProperty(window, 'scrollY', { value: opts.scrollY, configurable: true });
  }
  if (opts.scrollHeight !== undefined) {
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      value: opts.scrollHeight,
      configurable: true,
    });
  }
}

beforeEach(async () => {
  await resetDbForTests();
  store = new MemoryFileStore();
  setFileStore(store);
  mockReaderViewport(new Set([DESKTOP_QUERY, READER_DESKTOP_QUERY]));

  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };

  let urlCounter = 0;
  URL.createObjectURL = vi.fn(() => `blob:visual-reader-test-${++urlCounter}`);
  URL.revokeObjectURL = vi.fn();

  scrollToSpy = vi.fn((arg?: ScrollToOptions | number, y?: number) => {
    const top = typeof arg === 'number' ? (y ?? 0) : (arg?.top ?? 0);
    Object.defineProperty(window, 'scrollY', { value: top, configurable: true });
  });
  window.scrollTo = scrollToSpy as unknown as typeof window.scrollTo;

  rafCallbacks = new Map();
  nextRafId = 1;
  window.requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => {
    const id = nextRafId++;
    rafCallbacks.set(id, callback);
    return id;
  });
  window.cancelAnimationFrame = vi.fn((id: number) => {
    rafCallbacks.delete(id);
  });

  Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  setWindowMetrics({ scrollY: 0, scrollHeight: 0 });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setFileStore(null);
  window.scrollTo = originalScrollTo;
  window.requestAnimationFrame = originalRaf;
  window.cancelAnimationFrame = originalCancelRaf;
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
  Reflect.deleteProperty(document, 'fullscreenEnabled');
  Reflect.deleteProperty(document, 'fullscreenElement');
  Reflect.deleteProperty(document, 'exitFullscreen');
  Reflect.deleteProperty(document.documentElement, 'requestFullscreen');
});

// ---------------------------------------------------------------------------------------------
// Data: real repos on fake-indexeddb, real zips in a MemoryFileStore.
// ---------------------------------------------------------------------------------------------

interface SeedFile {
  label: string;
  pages: number;
  /** A loose volume, without a chapter number. */
  volume?: number;
}

async function seedWork(
  files: SeedFile[],
  kind: 'comic' | 'manga' = 'comic',
): Promise<{ workId: string; files: WorkFile[] }> {
  const { work } = await createWorkWithFiles(0, { kind });
  const created: WorkFile[] = [];
  for (const [index, spec] of files.entries()) {
    const zip = await makeZip(
      Array.from({ length: spec.pages }, (_, page) => ({
        name: `${String(page + 1).padStart(3, '0')}.jpg`,
        data: fakeImage(page + 1),
      })),
    );
    const file = await workFileRepo.create(
      workFileInput(work.id, {
        label: spec.label,
        fileName: `chapter-${index + 1}.cbz`,
        number: spec.volume === undefined ? index + 1 : null,
        volume: spec.volume ?? null,
        sortIndex: index + 1,
        pageCount: spec.pages,
      }),
    );
    await store.put(file.storageKey, zip);
    created.push(file);
  }
  return { workId: work.id, files: created };
}

async function saveVisual(workId: string, patch: Partial<VisualSettings>): Promise<void> {
  const values = await readerSettingsRepo.getForWork(workId);
  await act(async () => {
    await readerSettingsRepo.save(workId, { ...values, visual: { ...values.visual, ...patch } });
  });
}

/**
 * Runs the passive effects React still has pending. A settings write makes the live query re-render
 * the reader outside `act`, and the DOM appearing does not mean its effects ran yet: the strip's
 * scroll listener and the single view's page loads are registered by those effects.
 */
async function flushEffects(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

async function openReader(file: WorkFile, totalPages: number): Promise<Router> {
  const router = await renderApp(readerPath(file.id));
  const slider = await screen.findByRole('slider', { hidden: true });
  expect(slider).toHaveAttribute('aria-valuemax', String(totalPages));
  await waitFor(() => expect(screen.getAllByRole('img').length).toBeGreaterThan(0));
  return router;
}

// ---------------------------------------------------------------------------------------------
// Input helpers
// ---------------------------------------------------------------------------------------------

function press(key: string, init: KeyboardEventInit = {}): boolean {
  return fireEvent.keyDown(document.body, { key, ...init });
}

function currentPage(): number {
  const slider = screen.getByRole('slider', {
    name: READER_CONTROLS_LABELS.pageBar,
    hidden: true,
  });
  return Number(slider.getAttribute('aria-valuenow'));
}

const STAGE_WIDTH = 900;

/** A tap at `ratio` (0..1) across the single-page stage. */
function tapAt(ratio: number): void {
  const stage = screen.getByTestId('paged-stage');
  vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: STAGE_WIDTH,
    bottom: 600,
    width: STAGE_WIDTH,
    height: 600,
    toJSON: () => ({}),
  });
  const pointer = { pointerId: 1, button: 0, pointerType: 'mouse', clientY: 300 };
  fireEvent.pointerDown(stage, { ...pointer, clientX: ratio * STAGE_WIDTH });
  fireEvent.pointerUp(stage, { ...pointer, clientX: ratio * STAGE_WIDTH });
}

function readerRoot(): HTMLElement {
  const root = document.querySelector<HTMLElement>('[data-background]');
  if (root === null) throw new Error('No reader root');
  return root;
}

function hudIsVisible(): boolean {
  return screen.getByTestId('reader-controls').getAttribute('aria-hidden') === 'false';
}

/** jsdom decodes nothing: every page that arrives gets a portrait size. */
async function decodePages(): Promise<void> {
  for (;;) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const pending = document.querySelectorAll('img:not([data-decoded])');
    if (pending.length === 0) return;
    for (const image of pending) loadImage(image, [600, 900]);
  }
}

// ---------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------

describe('VisualReader direction (AC 4)', () => {
  it('RTL (manga default): ← advances, → goes back, the right tap zone goes back and the left one advances', async () => {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 5 }], 'manga');
    await openReader(files[0]!, 5);
    expect(currentPage()).toBe(1);

    expect(press('ArrowLeft')).toBe(false);
    expect(currentPage()).toBe(2);
    press('ArrowLeft');
    expect(currentPage()).toBe(3);
    press('ArrowRight');
    expect(currentPage()).toBe(2);

    tapAt(0.1);
    expect(currentPage()).toBe(3);
    tapAt(0.9);
    expect(currentPage()).toBe(2);
    expect(await screen.findByAltText(READER_LABELS.pageAlt(2, 5))).toBeInTheDocument();
  });

  it('LTR (comic default): → advances, ← goes back, the right tap zone advances: the mirror image', async () => {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 5 }], 'comic');
    await openReader(files[0]!, 5);

    press('ArrowRight');
    expect(currentPage()).toBe(2);
    press('ArrowLeft');
    expect(currentPage()).toBe(1);

    tapAt(0.9);
    expect(currentPage()).toBe(2);
    tapAt(0.1);
    expect(currentPage()).toBe(1);
  });

  it('follows an explicit direction over the work kind, live, when the settings change', async () => {
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 5 }], 'comic');
    await openReader(files[0]!, 5);

    press('ArrowRight');
    expect(currentPage()).toBe(2);

    await saveVisual(workId, { direction: 'rtl' });
    await waitFor(() => {
      press('ArrowLeft');
      expect(currentPage()).toBe(3);
    });
    press('ArrowRight');
    expect(currentPage()).toBe(2);
  });

  it('the centre tap toggles the HUD and clicks inside the HUD never turn pages or toggle it', async () => {
    const { files } = await seedWork([
      { label: 'Cap. 1', pages: 5 },
      { label: 'Cap. 2', pages: 4 },
    ]);
    await openReader(files[0]!, 5);
    expect(hudIsVisible()).toBe(true);

    tapAt(0.5);
    expect(hudIsVisible()).toBe(false);
    tapAt(0.5);
    expect(hudIsVisible()).toBe(true);

    const chaptersButton = screen.getByRole('button', { name: READER_CONTROLS_LABELS.chapters });
    fireEvent.pointerDown(chaptersButton, { pointerId: 1, button: 0, clientX: 880, clientY: 100 });
    fireEvent.pointerUp(chaptersButton, { pointerId: 1, button: 0, clientX: 880, clientY: 100 });
    fireEvent.click(chaptersButton);
    expect(
      screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.chapters }),
    ).toBeInTheDocument();
    expect(currentPage()).toBe(1);
    expect(hudIsVisible()).toBe(true);
  });
});

describe('VisualReader mode switch (AC 6)', () => {
  it('keeps the page from single page to long strip and back', async () => {
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 5 }]);
    const pageHeight = estimateDefaultPageHeight(900);
    setWindowMetrics({ scrollHeight: 5 * pageHeight + 400 });
    await openReader(files[0]!, 5);

    press('ArrowRight');
    press('ArrowRight');
    expect(currentPage()).toBe(3);

    // Single → long strip: the strip opens on the current page.
    scrollToSpy.mockClear();
    await saveVisual(workId, { mode: 'longStrip' });
    await waitFor(() => expect(document.querySelector('[data-index="2"]')).not.toBeNull());
    await flushEffects(); // the strip's scroll listener is registered by a passive effect
    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 2 * pageHeight }));
    expect(currentPage()).toBe(3);

    // The reader scrolls on to page 4: the HUD follows.
    setWindowMetrics({ scrollY: 3 * pageHeight, scrollHeight: 5 * pageHeight + 400 });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(currentPage()).toBe(4);

    // Long strip → single: the page shown is the one the strip reached.
    await saveVisual(workId, { mode: 'single' });
    await waitFor(() => expect(document.querySelector('[data-index]')).toBeNull());
    await flushEffects(); // the single view loads its pages from passive effects
    expect(await screen.findByAltText(READER_LABELS.pageAlt(4, 5))).toBeInTheDocument();
    expect(currentPage()).toBe(4);
  });

  it('long strip: taps toggle the HUD only, the slider jumps the strip, the scroll keys step and ←/→ are left to the browser', async () => {
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 5 }]);
    const pageHeight = estimateDefaultPageHeight(900);
    setWindowMetrics({ scrollHeight: 5 * pageHeight + 400 });
    await saveVisual(workId, { mode: 'longStrip' });
    await openReader(files[0]!, 5);
    await waitFor(() => expect(document.querySelector('[data-index="0"]')).not.toBeNull());

    for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ' ']) {
      expect(press(key)).toBe(false);
    }
    for (const key of ['ArrowLeft', 'ArrowRight']) {
      expect(press(key)).toBe(true);
    }

    // stage > column > list > page
    const stage =
      document.querySelector('[data-index="0"]')?.parentElement?.parentElement?.parentElement;
    if (!stage) throw new Error('No long strip stage');
    fireEvent.pointerDown(stage, { pointerId: 1, button: 0, clientX: 20, clientY: 300 });
    fireEvent.pointerUp(stage, { pointerId: 1, button: 0, clientX: 20, clientY: 300 });
    expect(hudIsVisible()).toBe(false);
    expect(currentPage()).toBe(1);

    press('x');
    expect(hudIsVisible()).toBe(true);

    scrollToSpy.mockClear();
    press('End');
    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 4 * pageHeight }));
    press('Home');
    expect(scrollToSpy).toHaveBeenLastCalledWith(expect.objectContaining({ top: 0 }));
  });
});

describe('VisualReader per-work settings (AC 7)', () => {
  it('settings saved for work A through the sheet do not change the reader of work B', async () => {
    const a = await seedWork([{ label: 'A1', pages: 3 }], 'comic');
    const b = await seedWork([{ label: 'B1', pages: 4 }], 'comic');
    const router = await openReader(a.files[0]!, 3);
    expect(readerRoot()).toHaveAttribute('data-background', 'default');

    press('s');
    const dialog = screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.settingsTitle });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: READER_OPTIONS_LABELS.backgroundOled }));
    await waitFor(() => expect(readerRoot()).toHaveAttribute('data-background', 'oled'));
    fireEvent.click(screen.getByRole('radio', { name: READER_OPTIONS_LABELS.modeLongStrip }));
    await waitFor(() => expect(document.querySelector('[data-index="0"]')).not.toBeNull());

    // Work B keeps its own (default) settings: black-less stage and single page mode.
    await act(async () => {
      await router.navigate(readerPath(b.files[0]!.id));
    });
    expect(await screen.findByAltText(READER_LABELS.pageAlt(1, 4))).toBeInTheDocument();
    expect(readerRoot()).toHaveAttribute('data-background', 'default');
    expect(document.querySelector('[data-index]')).toBeNull();
    expect(await readerSettingsRepo.getByWork(b.workId)).toBeUndefined();

    // And A still has what was saved for it.
    await act(async () => {
      await router.navigate(readerPath(a.files[0]!.id));
    });
    await waitFor(() => expect(readerRoot()).toHaveAttribute('data-background', 'oled'));
    await waitFor(() => expect(document.querySelector('[data-index="0"]')).not.toBeNull());
  });
});

describe('VisualReader progress (AC 8, AC 9)', () => {
  it('opening records a reading session without turning a page', async () => {
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 5 }]);
    expect((await workRepo.get(workId))?.lastReadAt).toBeNull();

    await openReader(files[0]!, 5);

    await waitFor(async () => {
      const row = await progressRepo.getByWorkFileId(files[0]!.id);
      expect(row?.locator).toEqual({ type: 'cbz', pageIndex: 0, total: 5 });
    });
    expect((await workRepo.get(workId))?.lastReadAt).not.toBeNull();
  });

  it('reopening returns to the exact page', async () => {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 5 }]);
    await openReader(files[0]!, 5);
    press('ArrowRight');
    press('ArrowRight');
    expect(currentPage()).toBe(3);

    cleanup(); // unmount: the pending page is flushed
    await waitFor(async () => {
      const row = await progressRepo.getByWorkFileId(files[0]!.id);
      expect(row?.locator).toEqual({ type: 'cbz', pageIndex: 2, total: 5 });
    });

    await openReader(files[0]!, 5);
    expect(currentPage()).toBe(3);
    expect(await screen.findByAltText(READER_LABELS.pageAlt(3, 5))).toBeInTheDocument();
  });

  it('after reaching the last page, it reopens at page 1', async () => {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 5 }]);
    await openReader(files[0]!, 5);
    press('End');
    expect(currentPage()).toBe(5);

    cleanup();
    await waitFor(async () => {
      const row = await progressRepo.getByWorkFileId(files[0]!.id);
      expect(row?.completed).toBe(true);
    });

    await openReader(files[0]!, 5);
    expect(currentPage()).toBe(1);
  });

  it('moving to another file writes the pending page to the old file only (fake timers)', async () => {
    const { files } = await seedWork([
      { label: 'Cap. 1', pages: 5 },
      { label: 'Cap. 2', pages: 3 },
    ]);
    const [fileA, fileB] = [files[0]!, files[1]!];
    const record = vi.spyOn(progressRepo, 'recordReadingSession');
    const router = await openReader(fileA, 5);
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    press('ArrowRight');
    press('ArrowRight');
    expect(currentPage()).toBe(3);
    act(() => {
      vi.advanceTimersByTime(500); // still inside the ~1 s debounce
    });
    expect(record).toHaveBeenCalledTimes(1);

    await act(async () => {
      await router.navigate(readerPath(fileB.id));
    });
    // Timers stay fake: let the app settle by hand (waitFor would wait on a faked clock).
    for (
      let round = 0;
      round < 60 && screen.queryByAltText(READER_LABELS.pageAlt(1, 3)) === null;
      round++
    ) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20);
        await new Promise((resolve) => setImmediate(resolve));
      });
    }
    expect(screen.getByAltText(READER_LABELS.pageAlt(1, 3))).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000); // the old file's debounce would have fired by now
      await new Promise((resolve) => setImmediate(resolve));
    });
    vi.useRealTimers();
    await waitFor(() => expect(record).toHaveBeenCalledTimes(3));

    const saves = record.mock.calls.map(([input]) => [input.workFileId, input.locator]);
    expect(saves).toEqual([
      [fileA.id, { type: 'cbz', pageIndex: 0, total: 5 }],
      [fileA.id, { type: 'cbz', pageIndex: 2, total: 5 }],
      [fileB.id, { type: 'cbz', pageIndex: 0, total: 3 }],
    ]);
    expect((await progressRepo.getByWorkFileId(fileA.id))?.locator).toEqual({
      type: 'cbz',
      pageIndex: 2,
      total: 5,
    });
    expect((await progressRepo.getByWorkFileId(fileB.id))?.locator).toEqual({
      type: 'cbz',
      pageIndex: 0,
      total: 3,
    });
  });
});

describe('VisualReader end of file (AC 10)', () => {
  it('single page: the card shows only when going past the last page, never on landing on it', async () => {
    const { files } = await seedWork([
      { label: 'Cap. 1', pages: 3 },
      { label: 'Cap. 2', pages: 2 },
    ]);
    await openReader(files[0]!, 3);

    press('End');
    expect(currentPage()).toBe(3);
    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') })).toBeNull();

    press('ArrowRight');
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: READER_LABELS.readNext })).toHaveFocus();
    expect(currentPage()).toBe(3);

    // Going back closes the card first, then the page turns.
    press('ArrowLeft');
    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') })).toBeNull();
    expect(currentPage()).toBe(3);
    press('ArrowLeft');
    expect(currentPage()).toBe(2);

    // A tap past the last page opens it too.
    press('End');
    tapAt(0.9);
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') }),
    ).toBeInTheDocument();
  });

  it('works across a 3-file work: "Ler próximo" opens the next file, the last one says the work is finished', async () => {
    const { files } = await seedWork([
      { label: 'Cap. 1', pages: 3 },
      { label: 'Cap. 2', pages: 4 },
      { label: 'Cap. 3', pages: 2 },
    ]);
    await openReader(files[0]!, 3);

    press('End');
    press('ArrowRight');
    fireEvent.click(screen.getByRole('link', { name: READER_LABELS.readNext }));
    expect(await screen.findByAltText(READER_LABELS.pageAlt(1, 4))).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') })).toBeNull();

    press('End');
    press('ArrowRight');
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Cap. 3') }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: READER_LABELS.readNext }));
    expect(await screen.findByAltText(READER_LABELS.pageAlt(1, 2))).toBeInTheDocument();

    press('End');
    press('ArrowRight');
    expect(screen.getByRole('heading', { name: READER_LABELS.finishedWork })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: READER_LABELS.readNext })).toBeNull();
    expect(screen.getByRole('link', { name: READER_LABELS.backToWork })).toBeInTheDocument();
  });

  it('long strip: the card is rendered in the flow after the pages', async () => {
    const { workId, files } = await seedWork([
      { label: 'Cap. 1', pages: 3 },
      { label: 'Cap. 2', pages: 2 },
    ]);
    await saveVisual(workId, { mode: 'longStrip' });
    await openReader(files[0]!, 3);
    await waitFor(() => expect(document.querySelector('[data-index="0"]')).not.toBeNull());

    const card = screen.getByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') });
    const lastRenderedPage = [...document.querySelectorAll('[data-index]')].at(-1);
    expect(lastRenderedPage).toBeDefined();
    expect(
      lastRenderedPage!.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    // Not focused by itself in the strip (only the single-page overlay takes focus).
    expect(screen.getByRole('link', { name: READER_LABELS.readNext })).not.toHaveFocus();
  });

  it('long strip with nothing to scroll: opening marks nothing, "Ler próximo" marks the file read', async () => {
    const { workId, files } = await seedWork([
      { label: 'Cap. 1', pages: 3 },
      { label: 'Cap. 2', pages: 2 },
    ]);
    await saveVisual(workId, { mode: 'longStrip' });
    // The end card is on screen and the document is shorter than the window: no scroll is possible.
    setWindowMetrics({ scrollY: 0, scrollHeight: 400 });

    await openReader(files[0]!, 3);
    await waitFor(() => expect(document.querySelector('[data-index="0"]')).not.toBeNull());
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') }),
    ).toBeInTheDocument();
    await waitFor(async () => {
      const row = await progressRepo.getByWorkFileId(files[0]!.id);
      expect(row?.locator).toEqual({ type: 'cbz', pageIndex: 0, total: 3 });
    });
    expect((await progressRepo.getByWorkFileId(files[0]!.id))?.completed).toBe(false);

    fireEvent.click(screen.getByRole('link', { name: READER_LABELS.readNext }));
    await waitFor(async () => {
      const row = await progressRepo.getByWorkFileId(files[0]!.id);
      expect(row?.completed).toBe(true);
    });
  });

  it('long strip with nothing to scroll: "Voltar para a obra" on the card marks the file read', async () => {
    const { workId, files } = await seedWork([
      { label: 'Cap. 1', pages: 3 },
      { label: 'Cap. 2', pages: 2 },
    ]);
    await saveVisual(workId, { mode: 'longStrip' });
    setWindowMetrics({ scrollY: 0, scrollHeight: 400 });

    await openReader(files[0]!, 3);
    await waitFor(() => expect(document.querySelector('[data-index="0"]')).not.toBeNull());
    await waitFor(async () => {
      const row = await progressRepo.getByWorkFileId(files[0]!.id);
      expect(row?.locator).toEqual({ type: 'cbz', pageIndex: 0, total: 3 });
    });

    fireEvent.click(screen.getByRole('link', { name: READER_LABELS.backToWork }));
    await waitFor(async () => {
      const row = await progressRepo.getByWorkFileId(files[0]!.id);
      expect(row?.completed).toBe(true);
    });
  });
});

describe('VisualReader states (AC 11)', () => {
  it('shows a quiet busy stage, without text or spinner, while the file opens', async () => {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    vi.spyOn(store, 'get').mockImplementation(() => new Promise<File>(() => undefined));

    renderAppNow(readerPath(files[0]!.id));
    await waitFor(() => expect(document.querySelector('[data-background]')).not.toBeNull());

    const stage = readerRoot();
    expect(stage).toHaveAttribute('aria-busy', 'true');
    expect(stage).toBeEmptyDOMElement();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('missing blob: "Este arquivo não está mais aqui" with "Voltar para a obra"', async () => {
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    vi.spyOn(store, 'get').mockRejectedValue(new DOMException('gone', 'NotFoundError'));

    await renderApp(readerPath(files[0]!.id));

    expect(await screen.findByText(READER_ERROR_LABELS.missingTitle)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: READER_LABELS.backToWork })).toHaveAttribute(
      'href',
      workPath(workId),
    );
    expect(screen.queryByRole('slider', { hidden: true })).toBeNull();
  });

  it('corrupt zip: "Não deu para ler este arquivo" with "Voltar para a obra"', async () => {
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await store.put(files[0]!.storageKey, new Blob([new Uint8Array(fakeImage(7, 200))]));

    await renderApp(readerPath(files[0]!.id));

    expect(await screen.findByText(READER_ERROR_LABELS.corruptTitle)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: READER_LABELS.backToWork })).toHaveAttribute(
      'href',
      workPath(workId),
    );
  });

  it('0-page zip: "Não deu para ler este arquivo" with "Voltar para a obra"', async () => {
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await store.put(
      files[0]!.storageKey,
      await makeZip([
        { name: 'readme.txt', data: 'nothing to read here' },
        { name: 'ComicInfo.xml', data: '<ComicInfo/>' },
      ]),
    );

    await renderApp(readerPath(files[0]!.id));

    expect(await screen.findByText(READER_ERROR_LABELS.corruptTitle)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: READER_LABELS.backToWork })).toHaveAttribute(
      'href',
      workPath(workId),
    );
  });
});

describe('VisualReader "Importar de novo" and "Tentar de novo" (spec 12)', () => {
  afterEach(() => setReimportDepsForTests());

  /** A file as imported (real hash of its bytes), with a saved page and its blob gone. */
  async function lostFile(): Promise<{ file: WorkFile; zip: Blob }> {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    const zip = await store.get(files[0]!.storageKey);
    const sha256 = createHash('sha256')
      .update(new Uint8Array(await zip.arrayBuffer()))
      .digest('hex');
    const file = await workFileRepo.update(files[0]!.id, {
      sourceSha256: sha256,
      sha256,
      sizeBytes: zip.size,
      storageKey: `files/${files[0]!.id}.cbz`,
    });
    await progressRepo.recordReadingSession({
      workFileId: file.id,
      locator: { type: 'cbz', pageIndex: 1, total: 3 },
      fraction: 0.66,
      reachedEnd: false,
    });
    // The new key holds nothing: answer as the device store does for a lost file.
    const get = store.get.bind(store);
    vi.spyOn(store, 'get').mockImplementation(async (key) => {
      if (!store.has(key)) throw new DOMException('gone', 'NotFoundError');
      return get(key);
    });
    setReimportDepsForTests({
      createPort: () => ({
        ...createInProcessWorkerPort({ fileStore: store, makeThumbnail: async () => null }),
        terminate: () => undefined,
      }),
      fileStore: store,
    });
    return { file, zip };
  }

  function pick(blob: Blob): void {
    fireEvent.change(screen.getByTestId('reimport-input'), {
      target: { files: [new File([blob], 'chapter.cbz')] },
    });
  }

  it('reopens at the saved page after the same file is picked', async () => {
    const { file, zip } = await lostFile();
    await renderApp(readerPath(file.id));
    await screen.findByText(READER_ERROR_LABELS.missingTitle);
    expect(screen.getByTestId('reimport-input')).toHaveAttribute('accept', '.cbz');

    pick(zip);

    const slider = await screen.findByRole('slider', { hidden: true });
    expect(slider).toHaveAttribute('aria-valuenow', '2');
    expect(screen.queryByText(READER_ERROR_LABELS.missingTitle)).toBeNull();
  });

  it('says it is another file and keeps the button working', async () => {
    const { file } = await lostFile();
    await renderApp(readerPath(file.id));
    await screen.findByText(READER_ERROR_LABELS.missingTitle);

    pick(await makeZip([{ name: '001.jpg', data: fakeImage(99) }]));

    expect(await screen.findAllByText(REIMPORT_LABELS.differentFile)).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: READER_ERROR_LABELS.reimport })).not.toHaveAttribute(
      'aria-busy',
      'true',
    );
    // Nothing was written for the file.
    expect(store.has(file.storageKey)).toBe(false);
  });

  it('opens a corrupt file again on "Tentar de novo"', async () => {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    const good = await store.get(files[0]!.storageKey);
    await store.put(files[0]!.storageKey, new Blob([new Uint8Array(fakeImage(7, 200))]));
    await renderApp(readerPath(files[0]!.id));
    await screen.findByText(READER_ERROR_LABELS.corruptTitle);

    await store.put(files[0]!.storageKey, good);
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    expect(await screen.findByRole('slider', { hidden: true })).toBeInTheDocument();
  });
});

describe('VisualReader keyboard and panels (AC 12)', () => {
  it('C, S and ? open the chapters drawer, the settings drawer and the shortcuts dialog, and their own key closes them', async () => {
    const { files } = await seedWork([
      { label: 'Cap. 1', pages: 3 },
      { label: 'Cap. 2', pages: 2 },
    ]);
    await openReader(files[0]!, 3);

    expect(press('c')).toBe(false);
    expect(
      screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.chapters }),
    ).toBeInTheDocument();
    press('c');
    expect(screen.queryByRole('dialog')).toBeNull();

    press('s');
    expect(
      screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.settingsTitle }),
    ).toBeInTheDocument();
    press('s');
    expect(screen.queryByRole('dialog')).toBeNull();

    press('?');
    expect(
      screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.shortcutsTitle }),
    ).toBeInTheDocument();
    press('?');
    expect(screen.queryByRole('dialog')).toBeNull();

    // Held-down key (repeat) does not toggle panels.
    press('s', { repeat: true });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('one-file work omits chapters controls and ignores C', async () => {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await openReader(files[0]!, 3);

    expect(screen.queryByRole('button', { name: READER_CONTROLS_LABELS.chapters })).toBeNull();
    expect(press('c')).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('while a panel is open only Esc and its own key are handled: pages do not turn and the HUD does not toggle', async () => {
    const { files } = await seedWork([
      { label: 'Cap. 1', pages: 4 },
      { label: 'Cap. 2', pages: 2 },
    ]);
    await openReader(files[0]!, 4);
    press('s');
    expect(
      screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.settingsTitle }),
    ).toBeInTheDocument();

    expect(press('ArrowRight')).toBe(true);
    expect(press(' ')).toBe(false);
    expect(press('PageDown')).toBe(false);
    expect(press('End')).toBe(false);
    expect(press('Home')).toBe(false);
    expect(press('ArrowDown')).toBe(false);
    press('x');
    press('c');
    expect(currentPage()).toBe(1);
    expect(hudIsVisible()).toBe(true);
    expect(screen.queryByRole('dialog', { name: READER_CONTROLS_LABELS.chapters })).toBeNull();

    // Also when focus is inside the drawer title in longStrip mode: scroll keys are prevented
    // so they cannot scroll the reading document behind it.
    fireEvent.click(screen.getByRole('radio', { name: READER_OPTIONS_LABELS.modeLongStrip }));
    await waitFor(() => expect(document.querySelector('[data-index="0"]')).not.toBeNull());
    const heading = screen.getByRole('heading', { name: READER_CONTROLS_LABELS.settingsTitle });
    heading.focus();
    for (const key of ['PageDown', 'PageUp', 'Home', 'End', ' ', 'ArrowDown', 'ArrowUp']) {
      expect(fireEvent.keyDown(heading, { key })).toBe(false);
    }

    press('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: READER_CONTROLS_LABELS.readingModeCurrent(READER_CONTROLS_LABELS.modeLongStrip),
      }),
    );
    await waitFor(() => expect(document.querySelector('[data-index]')).toBeNull());
    press('ArrowRight');
    expect(currentPage()).toBe(2);
  });

  it('Esc closes the topmost thing (panel, then the end card) and then goes back to the work', async () => {
    const { workId, files } = await seedWork([
      { label: 'Cap. 1', pages: 2 },
      { label: 'Cap. 2', pages: 2 },
    ]);
    const router = await openReader(files[0]!, 2);

    press('End');
    press('ArrowRight');
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') }),
    ).toBeInTheDocument();
    press('c');
    expect(
      screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.chapters }),
    ).toBeInTheDocument();

    press('Escape'); // the panel first
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(readerPath(files[0]!.id));

    press('Escape'); // then the end card
    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') })).toBeNull();
    expect(router.state.location.pathname).toBe(readerPath(files[0]!.id));

    press('Escape'); // then back to the work
    await waitFor(() => expect(router.state.location.pathname).toBe(workPath(workId)));
  });

  it('Esc in full screen (and right after leaving) does nothing in the reader, and the next Esc works', async () => {
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 2 }]);
    const router = await openReader(files[0]!, 2);

    let now = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    let fullscreenElement: Element | null = document.documentElement;
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    });

    press('s');
    expect(
      screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.settingsTitle }),
    ).toBeInTheDocument();

    // Esc while fullscreen is active: panel stays open and stays in reader.
    press('Escape');
    expect(
      screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.settingsTitle }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(readerPath(files[0]!.id));

    // Esc within 300 ms of fullscreenchange: still ignored.
    fullscreenElement = null;
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    now += 200;
    press('Escape');
    expect(
      screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.settingsTitle }),
    ).toBeInTheDocument();

    // After 300 ms: first Esc closes panel, second Esc goes back to work.
    now += 200;
    press('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.state.location.pathname).toBe(readerPath(files[0]!.id));

    press('Escape');
    await waitFor(() => expect(router.state.location.pathname).toBe(workPath(workId)));
  });

  it('hides controls inert while keeping the progress bar and open panels interactive', async () => {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 4 }]);
    await openReader(files[0]!, 4);

    const settingsBtn = screen.getByRole('button', { name: READER_CONTROLS_LABELS.settings });
    settingsBtn.focus();
    expect(settingsBtn).toHaveFocus();

    press('x');
    expect(hudIsVisible()).toBe(false);
    expect(screen.getByTestId('reader-controls')).toHaveAttribute('inert');
    expect(settingsBtn).not.toHaveFocus();
    expect(
      screen.getByRole('slider', { name: READER_CONTROLS_LABELS.pageBar }),
    ).toBeInTheDocument();

    press('s');
    const dialog = screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.settingsTitle });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: READER_OPTIONS_LABELS.done }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('mode button cycles single <-> longStrip (also from stored double) and preserves panel edits', async () => {
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 5 }]);
    await saveVisual(workId, { mode: 'double' });
    await openReader(files[0]!, 5);

    press('ArrowRight');
    expect(currentPage()).toBe(2);

    // Stored `double` shows as single, so the mode button switches to longStrip and keeps page 2.
    press('s');
    fireEvent.click(screen.getByRole('radio', { name: READER_OPTIONS_LABELS.backgroundWhite }));
    fireEvent.click(
      screen.getByRole('button', {
        name: READER_CONTROLS_LABELS.readingModeCurrent(READER_CONTROLS_LABELS.modeSingle),
      }),
    );

    await waitFor(async () => {
      const stored = await readerSettingsRepo.getByWork(workId);
      expect(stored?.visual.background).toBe('white');
      expect(stored?.visual.mode).toBe('longStrip');
    });
    expect(currentPage()).toBe(2);

    // Two quick presses return to the starting mode (longStrip -> single -> longStrip).
    const updateSpy = vi.spyOn(readerSettingsRepo, 'updateFields');
    const modeBtn = await screen.findByRole('button', {
      name: READER_CONTROLS_LABELS.readingModeCurrent(READER_CONTROLS_LABELS.modeLongStrip),
    });
    fireEvent.click(modeBtn);
    fireEvent.click(modeBtn);
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(2));
    await waitFor(async () => {
      const stored = await readerSettingsRepo.getByWork(workId);
      expect(stored?.visual.mode).toBe('longStrip');
    });
  });

  it('X toggles the HUD, and letters are ignored while a text field has focus', async () => {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await openReader(files[0]!, 3);
    expect(hudIsVisible()).toBe(true);

    press('x');
    expect(hudIsVisible()).toBe(false);
    press('x');
    expect(hudIsVisible()).toBe(true);

    const field = document.createElement('input');
    field.type = 'text';
    document.body.append(field);
    field.focus();
    for (const key of ['x', 'c', 's', 'f', '?']) {
      expect(fireEvent.keyDown(field, { key })).toBe(true);
    }
    expect(hudIsVisible()).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    field.remove();
  });

  it('F toggles the fullscreen when it is enabled, and the control follows fullscreenchange', async () => {
    const requestFullscreen = vi.fn(() => Promise.resolve());
    const exitFullscreen = vi.fn(() => Promise.resolve());
    let fullscreenElement: Element | null = null;
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    Object.defineProperty(document, 'fullscreenElement', {
      get: () => fullscreenElement,
      configurable: true,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      value: exitFullscreen,
      configurable: true,
    });
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      value: requestFullscreen,
      configurable: true,
    });
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await openReader(files[0]!, 3);

    press('f');
    expect(requestFullscreen).toHaveBeenCalledTimes(1);

    fullscreenElement = document.documentElement;
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    const exit = await screen.findByRole('button', { name: READER_CONTROLS_LABELS.exitFullscreen });
    fireEvent.click(exit);
    expect(exitFullscreen).toHaveBeenCalledTimes(1);

    fullscreenElement = null;
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(
      await screen.findByRole('button', { name: READER_CONTROLS_LABELS.fullscreen }),
    ).toBeInTheDocument();
  });

  it('swallows a refused fullscreen request quietly', async () => {
    const requestFullscreen = vi.fn(() => Promise.reject(new TypeError('not allowed')));
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      value: requestFullscreen,
      configurable: true,
    });
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await openReader(files[0]!, 3);

    press('f');
    await act(async () => {
      await Promise.resolve();
    });

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(currentPage()).toBe(1);
  });

  it('hides the fullscreen control and ignores F when the Fullscreen API is not enabled', async () => {
    const requestFullscreen = vi.fn(() => Promise.resolve());
    Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true });
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      value: requestFullscreen,
      configurable: true,
    });
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await openReader(files[0]!, 3);

    expect(screen.queryByRole('button', { name: READER_CONTROLS_LABELS.fullscreen })).toBeNull();
    press('f');
    expect(requestFullscreen).not.toHaveBeenCalled();
  });

  it.each([
    ['default', styles.bgDefault],
    ['oled', styles.bgOled],
    ['white', styles.bgWhite],
  ] as const)(
    'paints the %s stage background on the reader root',
    async (background, className) => {
      const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
      if (background !== 'default') await saveVisual(workId, { background });
      await openReader(files[0]!, 3);

      const root = readerRoot();
      expect(root).toHaveAttribute('data-background', background);
      expect(root.className).toContain(className);
      for (const other of [styles.bgDefault, styles.bgOled, styles.bgWhite]) {
        if (other !== className) expect(root.className).not.toContain(other);
      }
    },
  );

  it('updates the stage background live when the setting changes', async () => {
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await openReader(files[0]!, 3);
    expect(readerRoot()).toHaveAttribute('data-background', 'default');

    await saveVisual(workId, { background: 'white' });
    await waitFor(() => expect(readerRoot()).toHaveAttribute('data-background', 'white'));
    await saveVisual(workId, { background: 'oled' });
    await waitFor(() => expect(readerRoot()).toHaveAttribute('data-background', 'oled'));
    expect(currentPage()).toBe(1);
  });
});

describe('VisualReader double page (spec 18)', () => {
  function pagesOnScreen(): string[] {
    return Array.from(document.querySelectorAll('[data-shown="true"] img'), (image) =>
      image.getAttribute('alt')!,
    );
  }

  const spread = (total: number, ...pages: number[]): string[] =>
    pages.map((page) => READER_LABELS.pageAlt(page, total));

  async function openDouble(pages: number): Promise<{ file: WorkFile; workId: string }> {
    mockReaderViewport(new Set([DESKTOP_QUERY, READER_DESKTOP_QUERY, LANDSCAPE_QUERY]));
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages }]);
    await saveVisual(workId, { mode: 'double' });
    // The loading screen stays until the first spread has its sizes.
    await renderAppNow(readerPath(files[0]!.id));
    await waitFor(async () => {
      await decodePages();
      expect(pagesOnScreen()).toHaveLength(2);
    });
    return { file: files[0]!, workId };
  }

  const bar = (): HTMLElement =>
    screen.getByRole('slider', { name: READER_CONTROLS_LABELS.pageBar });

  it('the arrows of the focused bar turn the spread, both ways, up to the last page', async () => {
    const { file } = await openDouble(6);
    expect(pagesOnScreen()).toEqual(spread(6, 1, 2));

    fireEvent.keyDown(bar(), { key: 'ArrowRight' });
    await decodePages();
    expect(pagesOnScreen()).toEqual(spread(6, 3, 4));
    expect(currentPage()).toBe(3);

    fireEvent.keyDown(bar(), { key: 'ArrowRight' });
    await decodePages();
    expect(pagesOnScreen()).toEqual(spread(6, 5, 6));
    // The last spread counts as the end.
    expect(currentPage()).toBe(6);

    fireEvent.keyDown(bar(), { key: 'ArrowLeft' });
    await decodePages();
    expect(pagesOnScreen()).toEqual(spread(6, 3, 4));
    expect(currentPage()).toBe(3);
    expect((await progressRepo.getByWorkFileId(file.id))?.completed ?? false).toBe(false);
  });

  it('an arrow pressed during a drag of the bar does not turn the release into a turn', async () => {
    await openDouble(8);
    const slider = bar();
    // 100 px a page, left to right.
    const rect = { x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 40, width: 800, height: 40 };
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({ ...rect, toJSON: () => rect });
    const pointer = { pointerId: 1, button: 0, pointerType: 'mouse', clientY: 20, isPrimary: true };
    fireEvent.pointerDown(slider, { ...pointer, clientX: 310 });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    await decodePages();
    expect(pagesOnScreen()).toEqual(spread(8, 3, 4));

    // Page 4 is one past the saved page: released there, the drag goes to it, on the same spread.
    fireEvent.pointerUp(slider, { ...pointer, clientX: 310 });
    await decodePages();
    expect(pagesOnScreen()).toEqual(spread(8, 3, 4));
  });

  it('changing the mode, there and back, never moves the saved page', async () => {
    const { workId, file } = await openDouble(6);
    press('ArrowRight');
    await decodePages();
    expect(currentPage()).toBe(3);

    // No page is turned: only the mode is written.
    for (const mode of ['longStrip', 'single', 'double'] as const) {
      await saveVisual(workId, { mode });
      await flushEffects();
      await decodePages();
      expect(currentPage()).toBe(3);
    }
    expect((await progressRepo.getByWorkFileId(file.id))?.completed ?? false).toBe(false);
  });

  it('"next" on the last spread opens the end card, and the previous key closes it first', async () => {
    await openDouble(4);
    press('ArrowRight');
    await decodePages();
    expect(currentPage()).toBe(4);
    expect(screen.queryByText(READER_LABELS.finishedWork)).toBeNull();

    press('ArrowRight');
    expect(screen.getByText(READER_LABELS.finishedWork)).toBeInTheDocument();
    press('ArrowLeft');
    expect(screen.queryByText(READER_LABELS.finishedWork)).toBeNull();
    expect(currentPage()).toBe(4);
  });
});

describe('VisualReader shortcuts list (spec 19)', () => {
  /** The rows of the dialog opened by `?`, as `[keys, description]`. */
  async function listed(
    files: SeedFile[],
    patch: Partial<VisualSettings> = {},
  ): Promise<[string[], string][]> {
    const seeded = await seedWork(files);
    await saveVisual(seeded.workId, patch);
    await renderApp(readerPath(seeded.files[0]!.id));
    await screen.findByRole('slider', { hidden: true });
    press('?', { shiftKey: true });
    const dialog = screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.shortcutsTitle });
    return Array.from(dialog.querySelectorAll('dl > div'), (row) => [
      Array.from(row.querySelectorAll('kbd'), (key) => key.textContent ?? ''),
      row.querySelector('dd')?.textContent ?? '',
    ]);
  }

  const rowsOf = (
    items: readonly { keys: readonly string[]; description: string }[],
  ): [string[], string][] => items.map((item) => [[...item.keys], item.description]);

  const TWO_CHAPTERS = [
    { label: 'Cap. 1', pages: 2 },
    { label: 'Cap. 2', pages: 2 },
  ];

  it('paged: every row, with "Capítulos"', async () => {
    expect(await listed(TWO_CHAPTERS)).toEqual(rowsOf(READER_CONTROLS_SHORTCUTS));
  });

  it('a work of one file: no C', async () => {
    expect(await listed([{ label: 'Cap. 1', pages: 2 }])).toEqual(
      rowsOf(READER_CONTROLS_SHORTCUTS.filter((item) => item.action !== 'chapters')),
    );
  });

  it('a work made of volumes: "Volumes"', async () => {
    const rows = await listed([
      { label: 'Vol. 1', pages: 2, volume: 1 },
      { label: 'Vol. 2', pages: 2, volume: 2 },
    ]);
    expect(rows).toContainEqual([['C'], READER_CONTROLS_LABELS.volumes]);
    expect(rows.map(([, description]) => description)).not.toContain(
      READER_CONTROLS_LABELS.chapters,
    );
  });

  it('long strip: Space goes down and up, and ← → are not listed', async () => {
    const rows = await listed(TWO_CHAPTERS, { mode: 'longStrip' });
    expect(rows.slice(0, 3)).toEqual([
      [['Espaço', 'PageDown', '↓'], 'Descer'],
      [['Shift + Espaço', 'PageUp', '↑'], 'Subir'],
      [['Home', 'End'], 'Primeira e última página'],
    ]);
    expect(rows.slice(3)).toEqual(
      rowsOf(READER_CONTROLS_SHORTCUTS.filter((item) => item.action !== 'pages')),
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Feature 18: the whole reader with automatic reading, zoom, filters and crop.
// ---------------------------------------------------------------------------------------------

let frameTime = 0;

/** Runs the frames of `ms` of time, 100 ms apart. */
function runFrames(ms: number): void {
  for (let passed = 0; passed < ms; passed += 100) {
    frameTime += 100;
    const pending = Array.from(rafCallbacks.values());
    rafCallbacks.clear();
    act(() => {
      for (const callback of pending) callback(frameTime);
    });
  }
}

const startButton = (): HTMLElement =>
  screen.getByRole('button', { name: READER_CONTROLS_LABELS.autoReadStart, hidden: true });

const isAutoReading = (): boolean =>
  screen.queryByRole('button', { name: READER_CONTROLS_LABELS.autoReadStop, hidden: true }) !==
  null;

/** Starts by the key and gives the loop its first frame, which counts no time. */
function play(): void {
  press('p');
  runFrames(100);
}

async function openWith(
  patch: Partial<VisualSettings>,
  pages = 5,
): Promise<{ file: WorkFile; workId: string; router: Router }> {
  const { workId, files } = await seedWork([
    { label: 'Cap. 1', pages },
    { label: 'Cap. 2', pages: 2 },
  ]);
  await saveVisual(workId, { autoTurnSeconds: 3, ...patch });
  const router = await openReader(files[0]!, pages);
  await flushEffects();
  await decodePages();
  return { file: files[0]!, workId, router };
}

async function savedProgress(file: WorkFile) {
  const row = await progressRepo.getByWorkFileId(file.id);
  return {
    page: row?.locator?.type === 'cbz' ? row.locator.pageIndex : null,
    completed: row?.completed ?? false,
  };
}

describe('VisualReader automatic reading, paged (spec 18)', () => {
  it('turns every `Avançar a cada`, stops on the last page without the end card and marks it read', async () => {
    const { file } = await openWith({}, 3);
    expect(startButton()).toHaveAttribute('aria-pressed', 'false');
    play();
    expect(isAutoReading()).toBe(true);
    expect(
      screen.getByRole('button', { name: READER_CONTROLS_LABELS.autoReadStop }),
    ).toHaveAccessibleDescription(READER_CONTROLS_LABELS.autoReadCountdown(3));

    runFrames(3100);
    expect(currentPage()).toBe(2);
    await decodePages();
    runFrames(3100);
    expect(currentPage()).toBe(3);

    expect(isAutoReading()).toBe(false);
    expect(startButton()).toBeDisabled();
    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') })).toBeNull();
    press('p');
    expect(isAutoReading()).toBe(false);

    cleanup();
    await waitFor(async () => expect((await savedProgress(file)).completed).toBe(true));
  });

  it('counts no time before the page is on screen', async () => {
    const { files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await saveVisual((await workFileRepo.get(files[0]!.id))!.workId, { autoTurnSeconds: 3 });
    await openReader(files[0]!, 3);
    play();
    runFrames(20_000);
    expect(currentPage()).toBe(1);
    expect(isAutoReading()).toBe(true);

    await decodePages();
    runFrames(3100);
    expect(currentPage()).toBe(2);
  });

  it('waits while a panel is open and goes on when it closes', async () => {
    await openWith({});
    play();
    press('s');
    runFrames(20_000);
    expect(currentPage()).toBe(1);
    press('s');
    expect(isAutoReading()).toBe(true);
    runFrames(3100);
    expect(currentPage()).toBe(2);
  });

  it.each<[string, () => void]>([
    ['the next key', () => void press('ArrowRight')],
    ['the End key', () => void press('End')],
    ['a tap that turns', () => tapAt(0.9)],
    [
      'the bar',
      () => {
        const bar = screen.getByRole('slider', { name: READER_CONTROLS_LABELS.pageBar });
        fireEvent.keyDown(bar, { key: 'ArrowRight' });
      },
    ],
    ['the button', () => fireEvent.click(screen.getByRole('button', { pressed: true }))],
    ['P', () => void press('p')],
    ['Esc', () => void press('Escape')],
  ])('stops with %s', async (_name, act_) => {
    await openWith({});
    play();
    act_();
    expect(isAutoReading()).toBe(false);
  });

  it('goes on when the controls are hidden or shown and when zooming', async () => {
    await openWith({});
    play();
    press('x');
    tapAt(0.5);
    press('+');
    press('-');
    press('Shift');
    expect(isAutoReading()).toBe(true);
    runFrames(3100);
    expect(currentPage()).toBe(2);
  });

  it('stops when the mode changes', async () => {
    await openWith({});
    play();
    fireEvent.click(
      screen.getByRole('button', {
        name: READER_CONTROLS_LABELS.readingModeCurrent(READER_CONTROLS_LABELS.modeSingle),
      }),
    );
    await waitFor(() => expect(document.querySelector('[data-index="0"]')).not.toBeNull());
    expect(isAutoReading()).toBe(false);
  });

  it('turns spreads in double page and stops on the last one, also when the file opens on it', async () => {
    mockReaderViewport(new Set([DESKTOP_QUERY, READER_DESKTOP_QUERY, LANDSCAPE_QUERY]));
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 4 }]);
    await saveVisual(workId, { mode: 'double', autoTurnSeconds: 3 });
    await renderAppNow(readerPath(files[0]!.id));
    const shown = () => document.querySelectorAll('[data-shown="true"] img').length;
    await waitFor(async () => {
      await decodePages();
      expect(shown()).toBe(2);
    });

    play();
    runFrames(3100);
    await decodePages();
    expect(currentPage()).toBe(4);
    runFrames(100);
    expect(isAutoReading()).toBe(false);
    expect(startButton()).toBeDisabled();
    expect(screen.queryByText(READER_LABELS.finishedWork)).toBeNull();

    // Back on an earlier spread, already loaded, there is something to read again.
    press('ArrowLeft');
    await decodePages();
    await waitFor(() => expect(startButton()).toBeEnabled());

    // A file that opens on the last spread has nothing to do.
    cleanup();
    await renderAppNow(readerPath(files[0]!.id));
    await waitFor(async () => {
      await decodePages();
      expect(shown()).toBe(2);
    });
    press('End');
    await decodePages();
    await waitFor(() => expect(startButton()).toBeDisabled());
  });

  it('disables ▶ when the file opens on the last spread, whose saved page is not the last', async () => {
    mockReaderViewport(new Set([DESKTOP_QUERY, READER_DESKTOP_QUERY, LANDSCAPE_QUERY]));
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 4 }]);
    await saveVisual(workId, { mode: 'double' });
    await progressRepo.recordReadingSession({
      workFileId: files[0]!.id,
      locator: { type: 'cbz', pageIndex: 2, total: 4 },
      fraction: 0.75,
      reachedEnd: false,
    });
    await renderAppNow(readerPath(files[0]!.id));
    await waitFor(async () => {
      await decodePages();
      expect(document.querySelectorAll('[data-shown="true"] img')).toHaveLength(2);
    });
    expect(currentPage()).toBe(3);
    await waitFor(() => expect(startButton()).toBeDisabled());
  });
});

describe('VisualReader automatic reading, long strip (spec 18)', () => {
  const TALL = 20_000;

  async function openStrip(patch: Partial<VisualSettings>, height = TALL) {
    setWindowMetrics({ scrollHeight: height });
    const opened = await openWith({ mode: 'longStrip', ...patch }, 3);
    await waitFor(async () => {
      await decodePages();
      expect(document.querySelector('[data-index="0"][data-loaded="true"]')).not.toBeNull();
    });
    return opened;
  }

  const stripStage = (): Element => {
    // stage > column > list > page
    const page = document.querySelector('[data-index]');
    const stage = page?.parentElement?.parentElement?.parentElement;
    if (!stage) throw new Error('No long strip stage');
    return stage;
  };

  const tapStrip = (): void => {
    const pointer = { pointerId: 1, button: 0, clientX: 20, clientY: 300 };
    fireEvent.pointerDown(stripStage(), pointer);
    fireEvent.pointerUp(stripStage(), pointer);
  };

  it('scrolls at `Velocidade`, with no countdown', async () => {
    await openStrip({ autoScrollSpeed: 100 });
    play();
    runFrames(2000);
    expect(window.scrollY).toBeGreaterThanOrEqual(195);
    expect(window.scrollY).toBeLessThanOrEqual(200);
    expect(
      screen.getByRole('button', { name: READER_CONTROLS_LABELS.autoReadStop }),
    ).not.toHaveAttribute('aria-describedby');
  });

  it('steps by `Passo de rolagem` every `Avançar a cada`', async () => {
    await openStrip({ autoScrollMode: 'step', scrollStep: 50, scrollStyle: 'instant' });
    play();
    runFrames(2900);
    expect(window.scrollY).toBe(0);
    runFrames(200);
    expect(window.scrollY).toBe(400);
    runFrames(3000);
    expect(window.scrollY).toBe(800);
  });

  it.each([
    ['continuous', { autoScrollSpeed: 500 }],
    ['step', { autoScrollMode: 'step' as const, scrollStyle: 'instant' as const }],
  ])('%s: reaching the end reads the last page, stops and disables ▶', async (_name, patch) => {
    const { file } = await openStrip(patch, 2000);
    play();
    runFrames(10_000);
    expect(window.scrollY).toBe(1200);
    expect(isAutoReading()).toBe(false);
    expect(currentPage()).toBe(3);
    expect(startButton()).toBeDisabled();

    cleanup();
    await waitFor(async () => expect((await savedProgress(file)).completed).toBe(true));
  });

  it.each([
    ['continuous', { autoScrollSpeed: 500 }],
    ['step', { autoScrollMode: 'step' as const, scrollStyle: 'instant' as const }],
  ])('%s: stops at the last page, without scrolling into the end card', async (_name, patch) => {
    await openStrip(patch);
    const list = document.querySelector('[data-index]')!.parentElement!;
    const pages = Number.parseFloat(list.style.height);
    setWindowMetrics({ scrollHeight: pages + 500 });
    play();
    for (let second = 0; second < 40; second += 1) {
      runFrames(1000);
      await decodePages();
    }
    expect(window.scrollY).toBe(pages - window.innerHeight);
    expect(isAutoReading()).toBe(false);
    expect(currentPage()).toBe(3);
    expect(startButton()).toBeDisabled();
  });

  it.each(['x', 'f', '+', '-', 'ArrowDown', 'End', 'a', 'p'])(
    'contínua: the key %s stops it and does what it does',
    async (key) => {
      await openStrip({});
      play();
      scrollToSpy.mockClear();
      press(key);
      expect(isAutoReading()).toBe(false);
      expect(hudIsVisible()).toBe(key !== 'x');
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  const tool = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });

  const tapTool = (name: string | RegExp): void => {
    const button = tool(name);
    fireEvent.pointerDown(button.querySelector('svg') ?? button);
    fireEvent.click(button);
  };

  const pressTool = (name: string, key: string): void => {
    const button = tool(name);
    fireEvent.keyDown(button, { key });
    fireEvent.click(button);
  };

  it.each<[string, () => void]>([
    ['the key C', () => void press('c')],
    ['the key S', () => void press('s')],
    ['the key ?', () => void press('?', { shiftKey: true })],
    ['a tap on Capítulos', () => tapTool(READER_CONTROLS_LABELS.chapters)],
    ['a tap on the chapter of the top bar', () => tapTool(/^Abrir a lista/)],
    ['a tap on Configurações', () => tapTool(READER_CONTROLS_LABELS.settings)],
    ['a tap on Atalhos', () => tapTool(READER_CONTROLS_LABELS.shortcuts)],
    ['Enter on Configurações', () => pressTool(READER_CONTROLS_LABELS.settings, 'Enter')],
    ['Space on Atalhos', () => pressTool(READER_CONTROLS_LABELS.shortcuts, ' ')],
  ])('contínua: %s only pauses it, and it goes on when the panel closes', async (_name, open) => {
    await openStrip({ autoScrollSpeed: 100 });
    play();
    runFrames(1000);
    open();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(isAutoReading()).toBe(true);
    const held = window.scrollY;
    runFrames(20_000);
    expect(window.scrollY).toBe(held);

    press('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isAutoReading()).toBe(true);
    // No jump, and the time spent paused is not counted.
    const resumed = window.scrollY;
    runFrames(1000);
    expect(window.scrollY - resumed).toBeGreaterThanOrEqual(95);
    expect(window.scrollY - resumed).toBeLessThanOrEqual(100);
  });

  it('contínua: C on a one-file work opens nothing, so it stops', async () => {
    setWindowMetrics({ scrollHeight: TALL });
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await saveVisual(workId, { mode: 'longStrip' });
    await openReader(files[0]!, 3);
    await flushEffects();
    await decodePages();
    play();
    press('c');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isAutoReading()).toBe(false);
  });

  /** Like `decodePages`, but the last of the three pages stays on its way. */
  async function decodeAllButLast(): Promise<void> {
    const last = READER_LABELS.pageAlt(3, 3);
    for (;;) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      const pending = Array.from(document.querySelectorAll('img:not([data-decoded])')).filter(
        (image) => image.getAttribute('alt') !== last,
      );
      if (pending.length === 0) return;
      for (const image of pending) loadImage(image, [600, 900]);
    }
  }

  /** At the end of the strip, with the last page still loading. */
  async function openAtEndBeforeLastPage(): Promise<HTMLElement> {
    setWindowMetrics({ scrollHeight: TALL });
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 3 }]);
    await saveVisual(workId, { mode: 'longStrip' });
    await renderApp(readerPath(files[0]!.id));
    await waitFor(async () => {
      await decodeAllButLast();
      expect(document.querySelector('[data-index="0"][data-loaded="true"]')).not.toBeNull();
    });
    press('End');
    await flushEffects();
    setWindowMetrics({ scrollHeight: window.scrollY + window.innerHeight });
    act(() => void fireEvent.scroll(window));
    const last = await screen.findByAltText(READER_LABELS.pageAlt(3, 3));
    expect(currentPage()).toBe(3);
    expect(startButton()).toBeEnabled();
    return last;
  }

  it('disables ▶ at the end when the last page fails', async () => {
    const last = await openAtEndBeforeLastPage();
    fireEvent.error(last);
    await waitFor(() => expect(startButton()).toBeDisabled());
  });

  it('disables ▶ at the end when the last page loads with the estimated height', async () => {
    const last = await openAtEndBeforeLastPage();
    // 5 by 7 is the estimate: no height changes, so nothing scrolls or resizes.
    loadImage(last, [500, 700]);
    const page = document.querySelector('[data-index="2"]');
    await waitFor(() => expect(page).toHaveAttribute('data-loaded', 'true'));
    // At once: a later render, such as the one of the progress write, would hide a missed change.
    expect(startButton()).toBeDisabled();
  });

  it('gives the settings the width of the reading area, without the drawer', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    await openStrip({});
    press('s');
    // Automatic is 900 px of the 1020 px beside the 420 px drawer.
    expect(screen.getByRole('slider', { name: 'Largura da coluna' })).toHaveValue('88');
  });

  it('leaves a classic scrollbar out of the width given to the settings', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 1425,
      configurable: true,
    });
    try {
      await openStrip({});
      press('s');
      // Automatic is 900 px of the 1005 px left of the scrollbar and the drawer.
      expect(screen.getByRole('slider', { name: 'Largura da coluna' })).toHaveValue('90');
    } finally {
      Reflect.deleteProperty(document.documentElement, 'clientWidth');
    }
  });

  it('follows the width of the reading area while it is open', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    let areaWidth = 1005;
    const resized = new Set<ResizeObserverCallback>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe(target: Element): void {
          if (target.className === styles.area) resized.add(this.callback);
        }
        unobserve(): void {}
        disconnect(): void {
          resized.delete(this.callback);
        }
      },
    );
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
      return this.className === styles.area ? areaWidth : 0;
    });
    await openStrip({});
    press('s');
    const slider = screen.getByRole('slider', { name: 'Largura da coluna' });
    expect(slider).toHaveValue('90');

    areaWidth = 1125;
    act(() => {
      for (const callback of resized) callback([], {} as ResizeObserver);
    });
    expect(slider).toHaveValue('80');
  });

  describe('controls during `Contínua`, by layout (spec 19)', () => {
    const SMALL_LAYOUTS: [string, string[]][] = [
      ['phone', []],
      ['phone lying down', [PHONE_LANDSCAPE_QUERY, LANDSCAPE_QUERY]],
      ['tablet', [DESKTOP_QUERY]],
    ];

    const onPhone = (): void => mockReaderViewport(new Set());
    const barLabel = () => screen.queryByText(READER_CONTROLS_LABELS.pageOf(1, 3));

    it.each(SMALL_LAYOUTS)(
      '%s: they hide at the start; the tap that stops only shows them',
      async (_name, queries) => {
        mockReaderViewport(new Set(queries));
        await openStrip({});
        expect(hudIsVisible()).toBe(true);
        play();
        expect(hudIsVisible()).toBe(false);
        expect(barLabel()).toBeNull();
        expect(screen.getByRole('slider', { name: READER_CONTROLS_LABELS.pageBar })).toBeVisible();

        tapStrip();
        expect(isAutoReading()).toBe(false);
        expect(hudIsVisible()).toBe(true);
        expect(barLabel()).toBeInTheDocument();
        tapStrip();
        expect(hudIsVisible()).toBe(false);
      },
    );

    it('desktop: they stay', async () => {
      await openStrip({});
      play();
      expect(isAutoReading()).toBe(true);
      expect(hudIsVisible()).toBe(true);
    });

    it('the end of the strip shows them', async () => {
      onPhone();
      await openStrip({ autoScrollSpeed: 500 }, 2000);
      play();
      expect(hudIsVisible()).toBe(false);
      runFrames(10_000);
      expect(isAutoReading()).toBe(false);
      expect(hudIsVisible()).toBe(true);
    });

    it.each<[string, () => void]>([
      ['X', () => void press('x')],
      ['an arrow', () => void press('ArrowDown')],
      ['Esc', () => void press('Escape')],
      ['P', () => void press('p')],
      ['the wheel', () => void window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }))],
    ])('%s stops it and shows them', async (_name, stop) => {
      onPhone();
      await openStrip({});
      play();
      act(stop);
      expect(isAutoReading()).toBe(false);
      expect(hudIsVisible()).toBe(true);
    });

    it('a panel only pauses it, and closing it does not show them', async () => {
      onPhone();
      await openStrip({});
      play();
      press('s');
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      press('Escape');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(isAutoReading()).toBe(true);
      expect(hudIsVisible()).toBe(false);
    });

    it('the late click of the tap that stopped it does not press what just appeared', async () => {
      onPhone();
      const { router, file, workId } = await openStrip({});
      play();
      fireEvent.pointerDown(stripStage(), { pointerId: 1, button: 0, pointerType: 'touch' });
      // Its name carries the title of the work, unlike the link of the end card.
      const back = within(screen.getByTestId('reader-controls')).getByRole('link', {
        name: new RegExp(`^${READER_CONTROLS_LABELS.backToWork}`),
      });
      expect(fireEvent.click(back)).toBe(false);
      expect(router.state.location.pathname).toBe(readerPath(file.id));

      // The next tap on it is a real one.
      fireEvent.pointerDown(back);
      fireEvent.click(back);
      await waitFor(() => expect(router.state.location.pathname).toBe(workPath(workId)));
    });

    it('`Por passo` does not hide them', async () => {
      onPhone();
      await openStrip({ autoScrollMode: 'step' });
      play();
      expect(isAutoReading()).toBe(true);
      expect(hudIsVisible()).toBe(true);
    });

    it('a paged mode does not hide them', async () => {
      onPhone();
      await openWith({});
      play();
      expect(isAutoReading()).toBe(true);
      expect(hudIsVisible()).toBe(true);
    });
  });

  it('contínua: Esc only stops it, and a modifier alone does nothing', async () => {
    const { router, file } = await openStrip({});
    play();
    press('Shift');
    press('Control');
    expect(isAutoReading()).toBe(true);
    press('Escape');
    expect(isAutoReading()).toBe(false);
    expect(router.state.location.pathname).toBe(readerPath(file.id));
  });

  it('contínua: the tap that stops does nothing else, the next one hides the controls', async () => {
    await openStrip({});
    play();
    tapStrip();
    expect(isAutoReading()).toBe(false);
    expect(hudIsVisible()).toBe(true);
    tapStrip();
    expect(hudIsVisible()).toBe(false);
  });

  it('stops when the person scrolls by hand, by step too', async () => {
    await openStrip({ autoScrollMode: 'step' });
    play();
    act(() => void window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 })));
    expect(isAutoReading()).toBe(false);
  });

  it('by step, a key that is not a scroll leaves it running', async () => {
    await openStrip({ autoScrollMode: 'step' });
    play();
    press('x');
    expect(isAutoReading()).toBe(true);
    press('ArrowDown');
    expect(isAutoReading()).toBe(false);
  });
});

describe('VisualReader Space on a focused button, paged (spec 18)', () => {
  const settingsButton = (): HTMLElement =>
    screen.getByRole('button', { name: READER_CONTROLS_LABELS.settings });

  /** Space on ▶ and on a tool: the key is left to the button. */
  function pressSpaceOnButtons(): void {
    for (const button of [startButton(), settingsButton()]) {
      expect(fireEvent.keyDown(button, { key: ' ' })).toBe(true);
    }
  }

  it('single page: neither the page nor the saved progress moves, also on the last page', async () => {
    const { file } = await openWith({}, 3);
    press('ArrowRight');
    await decodePages();
    pressSpaceOnButtons();
    expect(currentPage()).toBe(2);
    cleanup();
    await waitFor(async () =>
      expect(await savedProgress(file)).toEqual({ page: 1, completed: false }),
    );

    await openReader(file, 3);
    await decodePages();
    press('End');
    await decodePages();
    pressSpaceOnButtons();
    expect(currentPage()).toBe(3);
    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Cap. 2') })).toBeNull();
  });

  it('double page: the unread last spread stays unread', async () => {
    mockReaderViewport(new Set([DESKTOP_QUERY, READER_DESKTOP_QUERY, LANDSCAPE_QUERY]));
    const { workId, files } = await seedWork([{ label: 'Cap. 1', pages: 4 }]);
    await saveVisual(workId, { mode: 'double' });
    await progressRepo.recordReadingSession({
      workFileId: files[0]!.id,
      locator: { type: 'cbz', pageIndex: 2, total: 4 },
      fraction: 0.75,
      reachedEnd: false,
    });
    await renderAppNow(readerPath(files[0]!.id));
    await waitFor(async () => {
      await decodePages();
      expect(document.querySelectorAll('[data-shown="true"] img')).toHaveLength(2);
    });

    pressSpaceOnButtons();
    await decodePages();
    expect(currentPage()).toBe(3);
    expect(screen.queryByText(READER_LABELS.finishedWork)).toBeNull();
    cleanup();
    await flushEffects();
    expect(await savedProgress(files[0]!)).toEqual({ page: 2, completed: false });
  });
});

describe('VisualReader zoom, filters and crop (spec 18)', () => {
  const firstPage = (): HTMLImageElement =>
    screen.getByAltText<HTMLImageElement>(READER_LABELS.pageAlt(1, 5));

  it('Esc closes the panel, stops the reading, returns to 1.0× and then leaves; reopening is 1.0×', async () => {
    const { router, file, workId } = await openWith({});
    press('+', { shiftKey: true });
    play();
    press('s');

    press('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isAutoReading()).toBe(true);
    press('Escape');
    expect(isAutoReading()).toBe(false);
    press('Escape');
    expect(router.state.location.pathname).toBe(readerPath(file.id));
    press('Escape');
    await waitFor(() => expect(router.state.location.pathname).toBe(workPath(workId)));

    await act(async () => {
      await router.navigate(readerPath(file.id));
    });
    await screen.findByRole('slider', { hidden: true });
    press('=');
    press('−');
    press('Escape');
    await waitFor(() => expect(router.state.location.pathname).toBe(workPath(workId)));
  });

  it('puts the filters on the page image, gray first', async () => {
    const { workId, file } = await openWith({});
    expect(firstPage().style.filter).toBe('');
    await saveVisual(workId, { grayscale: true, warmFilter: true, brightness: 70 });
    await waitFor(() =>
      expect(firstPage().style.filter).toBe('grayscale(1) sepia(0.35) brightness(70%)'),
    );
    expect(currentPage()).toBe(1);
    expect((await savedProgress(file)).completed).toBe(false);
  });

  it('shows the draft of a slider on screen without the reader writing it', async () => {
    const { workId } = await openWith({});
    press('s');
    const update = vi.spyOn(readerSettingsRepo, 'updateFields');
    const save = vi.spyOn(readerSettingsRepo, 'save');
    const slider = screen.getByRole('slider', { name: READER_OPTIONS_LABELS.brightness });
    fireEvent.change(slider, { target: { value: '60' } });
    runFrames(100);
    expect(firstPage().style.filter).toBe('brightness(60%)');
    // Whatever writes is the panel: one write of this field.
    await waitFor(async () => {
      expect((await readerSettingsRepo.getByWork(workId))?.visual.brightness).toBe(60);
    });
    expect(update.mock.calls.length + save.mock.calls.length).toBe(1);
  });

  it('crops the pages of the open reader and leaves no worker behind', async () => {
    const workers: Array<{ terminated: boolean }> = [];
    class FakeCropWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      terminated = false;
      constructor() {
        workers.push(this);
      }
      postMessage(): void {
        const crop = { left: 0.1, top: 0, right: 0.1, bottom: 0 };
        queueMicrotask(() => this.onmessage?.({ data: { ok: true, crop } } as MessageEvent));
      }
      terminate(): void {
        this.terminated = true;
      }
    }
    vi.stubGlobal('Worker', FakeCropWorker);
    vi.stubGlobal('OffscreenCanvas', class {});
    vi.stubGlobal('createImageBitmap', () => undefined);

    const { workId, file } = await openWith({});
    expect(workers).toHaveLength(0);
    expect(firstPage().style.width).toBe('100%');
    const url = firstPage().getAttribute('src');

    await saveVisual(workId, { cropBorders: true });
    await waitFor(() => expect(firstPage().style.width).toBe('125%'));
    expect(firstPage().getAttribute('src')).toBe(url);

    await saveVisual(workId, { cropBorders: false });
    await waitFor(() => expect(firstPage().style.width).toBe('100%'));
    expect(workers.every((worker) => worker.terminated)).toBe(true);

    // On again: the answers it had are used.
    await saveVisual(workId, { cropBorders: true });
    await waitFor(() => expect(firstPage().style.width).toBe('125%'));
    cleanup();
    expect(workers.every((worker) => worker.terminated)).toBe(true);
    expect((await savedProgress(file)).completed).toBe(false);
  });
});

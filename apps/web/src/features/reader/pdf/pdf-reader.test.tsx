import {
  act,
  cleanup,
  fireEvent,
  render as renderBare,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { ToastProvider } from '../../../ui';
import { MemoryRouter, useLocation } from 'react-router';
import { newId, type Progress, type Work, type WorkFile, defaultWorkFields } from '@estante/shared';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { workPath } from '../../../app/routes';
import { mockViewport } from '../../../app/test-utils';
import {
  EPUB_LABELS,
  PDF_LABELS,
  READER_ERROR_LABELS,
  READER_LABELS,
} from '../../../constants/labels';
import { setFileStore, type FileStore } from '../../../data/file-store';
import { MemoryFileStore } from '../../../data/file-store/memory-file-store';
import { progressRepo, type ReaderSession } from '../../../data/repos';

/** The reader tells failures through toasts. */
const render = (ui: ReactElement) => renderBare(ui, { wrapper: ToastProvider });

const mocks = vi.hoisted(() => {
  class PasswordException extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'PasswordException';
    }
  }
  class FileRangeTransport {
    constructor(readonly file: File) {}
  }
  class TextLayer {
    render = vi.fn(async () => undefined);
    cancel = vi.fn();
  }
  return {
    PasswordException,
    FileRangeTransport,
    TextLayer,
    getDocument: vi.fn(),
    ensurePdfWorker: vi.fn(),
    setLayerDimensions: vi.fn(),
  };
});

vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  getDocument: mocks.getDocument,
  PasswordException: mocks.PasswordException,
  TextLayer: mocks.TextLayer,
  setLayerDimensions: mocks.setLayerDimensions,
  AnnotationMode: { DISABLE: 0 },
  PixelsPerInch: { PDF_TO_CSS_UNITS: 96 / 72 },
}));
vi.mock('../../import/pdf', () => ({
  ensurePdfWorker: mocks.ensurePdfWorker,
  FileRangeTransport: mocks.FileRangeTransport,
}));

import { PdfReader } from './pdf-reader';
import { effectivePercent, FIT_WIDTH, zoomIn, zoomScale } from './zoom';

const NOW = '2026-01-01T12:00:00.000Z';
const HASH = '0'.repeat(64);
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
/** jsdom has no layout: the list falls back to `window.innerWidth`. */
const VIEWPORT_WIDTH = 1024;

// ---------------------------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------------------------

function makeWork(): Work {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    title: 'Manual do Observatório',
    sortTitle: 'manual do observatorio',
    seriesKey: null,
    kind: 'document',
    authors: [],
    description: null,
    genres: [],
    year: null,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
  };
}

function makeFile(workId: string, index: number): WorkFile {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    workId,
    fileName: `manual-${index}.pdf`,
    format: 'pdf',
    originalFormat: 'pdf',
    // The size of the stored blob below: a smaller one counts as missing.
    sizeBytes: 8,
    sourceSha256: HASH,
    sha256: HASH,
    storageKey: `files/manual-${index}.pdf`,
    coverKey: null,
    label: `Parte ${index}`,
    title: null,
    number: index,
    volume: null,
    sortIndex: index,
    pageCount: 300,
    importedAt: NOW,
  };
}

function makeProgress(workId: string, workFileId: string, pageNumber: number): Progress {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    workId,
    workFileId,
    locator: { type: 'pdf', pageNumber, total: 300 },
    fraction: pageNumber / 300,
    completed: false,
    lastReadAt: NOW,
  };
}

interface SessionOptions {
  fileCount?: number;
  /** Saved page of the opened file, per file index. */
  savedPages?: Record<number, number>;
  fileIndex?: number;
}

function makeSession(opts: SessionOptions = {}): ReaderSession {
  const work = makeWork();
  const files = Array.from({ length: opts.fileCount ?? 2 }, (_, index) =>
    makeFile(work.id, index + 1),
  );
  return sessionOf(work, files, opts.fileIndex ?? 0, opts.savedPages ?? {});
}

function sessionOf(
  work: Work,
  files: WorkFile[],
  fileIndex: number,
  savedPages: Record<number, number>,
): ReaderSession {
  const progress = Object.entries(savedPages).map(([index, page]) =>
    makeProgress(work.id, files[Number(index)]!.id, page),
  );
  return { work, files, file: files[fileIndex]!, progress, readerSettings: null };
}

// ---------------------------------------------------------------------------------------------
// PDF.js double
// ---------------------------------------------------------------------------------------------

interface MockPage {
  cleanup: Mock;
  render: Mock;
}

interface PdfOptions {
  outline?: unknown;
  destinations?: Record<string, unknown>;
}

/** Named destination `cap2` points at the page reference 7, which is the 50th page. */
const PAGE_REF_7_INDEX = 49;

function makePdf(numPages: number, opts: PdfOptions = {}) {
  const pages = new Map<number, MockPage>();
  return {
    numPages,
    pages,
    getPage: vi.fn(async (pageNumber: number) => {
      const page: MockPage & Record<string, unknown> = {
        cleanup: vi.fn(),
        render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
        getViewport: vi.fn(({ scale }: { scale: number }) => ({
          width: PAGE_WIDTH * scale,
          height: PAGE_HEIGHT * scale,
          scale,
        })),
        streamTextContent: vi.fn(() => ({})),
      };
      pages.set(pageNumber, page);
      return page;
    }),
    getOutline: vi.fn(async () => opts.outline ?? null),
    getDestination: vi.fn(async (name: string) => opts.destinations?.[name] ?? null),
    getPageIndex: vi.fn(async (ref: { num: number }) => (ref.num === 7 ? PAGE_REF_7_INDEX : 0)),
  };
}

type MockPdf = ReturnType<typeof makePdf>;

function makeTask(pdf: MockPdf | Error) {
  const task = {
    promise: pdf instanceof Error ? Promise.reject(pdf) : Promise.resolve(pdf),
    destroy: vi.fn(async () => undefined),
  };
  // A rejection nobody awaits yet must not trip the unhandled-rejection detector.
  task.promise.catch(() => undefined);
  return task;
}

function mockOpen(pdf: MockPdf | Error) {
  const task = makeTask(pdf);
  mocks.getDocument.mockReturnValueOnce(task);
  return task;
}

// ---------------------------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------------------------

let store: MemoryFileStore;
let recordSpy: Mock;
let scrollY = 0;
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(() => {
  mockViewport(true);
  mocks.getDocument.mockReset();
  mocks.ensurePdfWorker.mockReset();
  store = new MemoryFileStore();
  setFileStore(store);
  recordSpy = vi.spyOn(progressRepo, 'recordReadingSession').mockResolvedValue(undefined);

  // jsdom has no scrolling: a scroll moves `scrollY` and tells the list, like a browser would.
  scrollY = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
  // Tall enough that "the bottom of the scroll" is never reached by accident.
  Object.defineProperty(document.documentElement, 'scrollHeight', {
    configurable: true,
    get: () => 10_000_000,
  });
  vi.spyOn(window, 'scrollTo').mockImplementation((arg?: ScrollToOptions | number) => {
    if (typeof arg === 'object' && arg.top !== undefined) scrollY = arg.top;
    window.dispatchEvent(new Event('scroll'));
  });

  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setFileStore(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
  Reflect.deleteProperty(window, 'scrollY');
  Reflect.deleteProperty(document.documentElement, 'scrollHeight');
});

function PathProbe(): ReactElement {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

/** The route keys the reader by file: the harness does the same. */
function Harness({ session }: { session: ReaderSession }): ReactElement {
  return (
    <MemoryRouter initialEntries={['/ler/atual']}>
      <PdfReader session={session} key={session.file.id} />
      <PathProbe />
    </MemoryRouter>
  );
}

async function seed(session: ReaderSession): Promise<void> {
  for (const file of session.files) {
    await store.put(file.storageKey, new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
  }
}

async function openReader(session: ReaderSession, pdf: MockPdf) {
  await seed(session);
  const task = mockOpen(pdf);
  const utils = render(<Harness session={session} />);
  await screen.findByTestId('pdf-hud-chips');
  return { ...utils, task };
}

/** The first save happens right after the initial jump: it marks "the list is settled". */
async function waitForInitialJump(): Promise<void> {
  await waitFor(() => expect(recordSpy).toHaveBeenCalled());
}

function chipsHidden(): boolean {
  return screen.getByTestId('pdf-hud-chips').getAttribute('aria-hidden') === 'true';
}

function press(key: string): void {
  fireEvent.keyDown(document.body, { key });
}

const pathOf = (): string => screen.getByTestId('path').textContent ?? '';

function pageIndicator(page: number, total = 300): HTMLElement {
  return screen.getByRole('button', { name: PDF_LABELS.pageIndicator(page, total) });
}

function savedCalls(): Array<{ workFileId: string; pageNumber: number | null }> {
  return recordSpy.mock.calls.map(([input]) => {
    const { workFileId, locator } = input as {
      workFileId: string;
      locator: { type: string; pageNumber?: number } | null;
    };
    return { workFileId, pageNumber: locator?.pageNumber ?? null };
  });
}

const OUTLINE = [
  {
    title: 'Parte I',
    dest: null,
    url: null,
    items: [{ title: 'Capítulo 2', dest: 'cap2', url: null, items: [] }],
  },
  { title: 'Capítulo 150', dest: [149, { name: 'Fit' }], url: null, items: [] },
  { title: 'Destino quebrado', dest: 'perdido', url: null, items: [] },
  { title: 'Site da biblioteca', dest: null, url: 'https://example.org/ref', items: [] },
];

const DESTINATIONS = { cap2: [{ num: 7, gen: 0 }, { name: 'XYZ' }] };

function openOutline(): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: EPUB_LABELS.toc }));
  return screen.getByRole('dialog', { name: EPUB_LABELS.toc });
}

// ---------------------------------------------------------------------------------------------

describe('opening', () => {
  it('shows only the initial page first and only the visible window afterwards (300 pages)', async () => {
    const pdf = makePdf(300);
    await openReader(makeSession(), pdf);
    await waitForInitialJump();

    const requested = pdf.getPage.mock.calls.map(([pageNumber]) => pageNumber as number);
    expect(requested[0]).toBe(1);
    expect(requested.length).toBeLessThan(10);
    expect(Math.max(...requested)).toBeLessThanOrEqual(6);
    // Page 1 is the only page loaded before the list shows anything: never a loop over 1..N.
    expect(new Set(requested).size).toBe(requested.length);
    expect(pdf.getPage).not.toHaveBeenCalledWith(300);
    expect(screen.getByRole('group', { name: READER_LABELS.pageAlt(1, 300) })).toBeInTheDocument();
  });

  it('opens a saved page 150 with getPage(150) first and records 150, never page 1', async () => {
    const pdf = makePdf(300);
    await openReader(makeSession({ savedPages: { 0: 150 } }), pdf);
    await waitForInitialJump();

    const requested = pdf.getPage.mock.calls.map(([pageNumber]) => pageNumber as number);
    expect(requested[0]).toBe(150);
    expect(requested.length).toBeLessThan(12);
    expect(requested).not.toContain(300);
    expect(requested).toContain(151);

    expect(savedCalls()[0]).toEqual({
      workFileId: expect.any(String),
      pageNumber: 150,
    });
    expect(savedCalls().every((call) => call.pageNumber === 150)).toBe(true);
    expect(pageIndicator(150)).toBeInTheDocument();
  });

  it('cleans every loaded page and destroys the loading task on unmount', async () => {
    const pdf = makePdf(300);
    const { task, unmount } = await openReader(makeSession(), pdf);
    await waitForInitialJump();
    expect(task.destroy).not.toHaveBeenCalled();

    unmount();

    expect(task.destroy).toHaveBeenCalledTimes(1);
    expect(pdf.pages.size).toBeGreaterThan(0);
    for (const page of pdf.pages.values()) expect(page.cleanup).toHaveBeenCalled();
  });

  it('never passes a remote URL or data to PDF.js', async () => {
    await openReader(makeSession(), makePdf(3));

    const params = mocks.getDocument.mock.calls[0]![0] as Record<string, unknown>;
    expect(params).not.toHaveProperty('url');
    expect(params).not.toHaveProperty('data');
    expect(params).toMatchObject({ enableXfa: false, disableWorkerRendering: true });
  });

  it('shows a quiet busy stage while the document opens', async () => {
    const session = makeSession();
    await seed(session);
    mocks.getDocument.mockReturnValueOnce({
      promise: new Promise(() => undefined),
      destroy: vi.fn(async () => undefined),
    });

    const { container } = render(<Harness session={session} />);

    await waitFor(() => expect(mocks.getDocument).toHaveBeenCalled());
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByTestId('pdf-hud-chips')).not.toBeInTheDocument();
  });
});

describe('error screens', () => {
  function expectErrorScreen(message: string, session: ReaderSession): void {
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: READER_LABELS.backToWork })).toHaveAttribute(
      'href',
      workPath(session.work.id),
    );
    expect(screen.queryByTestId('pdf-hud-chips')).not.toBeInTheDocument();
  }

  it('shows the missing-file screen when the blob is gone (NotFoundError)', async () => {
    const failingStore: FileStore = {
      put: async () => undefined,
      delete: async () => undefined,
      usage: async () => ({ usedBytes: 0, quotaBytes: null }),
      get: async () => {
        throw new DOMException('A requested file could not be found', 'NotFoundError');
      },
    };
    setFileStore(failingStore);
    const session = makeSession();

    render(<Harness session={session} />);

    await screen.findByText(READER_ERROR_LABELS.missingTitle);
    expectErrorScreen(READER_ERROR_LABELS.missingTitle, session);
    expect(mocks.getDocument).not.toHaveBeenCalled();
  });

  it('shows the password screen for a PasswordException', async () => {
    const session = makeSession();
    await seed(session);
    mockOpen(new mocks.PasswordException('No password given'));

    render(<Harness session={session} />);

    await screen.findByText(READER_ERROR_LABELS.passwordTitle);
    expectErrorScreen(READER_ERROR_LABELS.passwordTitle, session);
  });

  it('shows the cannot-open screen for a corrupt file', async () => {
    const session = makeSession();
    await seed(session);
    mockOpen(Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' }));

    render(<Harness session={session} />);

    await screen.findByText(READER_ERROR_LABELS.corruptTitle);
    expectErrorScreen(READER_ERROR_LABELS.corruptTitle, session);
  });

  it('shows the cannot-open screen for a document without pages', async () => {
    const session = makeSession();
    await seed(session);
    mockOpen(makePdf(0));

    render(<Harness session={session} />);

    await screen.findByText(READER_ERROR_LABELS.corruptTitle);
    expectErrorScreen(READER_ERROR_LABELS.corruptTitle, session);
  });
});

describe('outline', () => {
  it('hides the Sumário button when the PDF has no outline', async () => {
    const pdf = makePdf(3);
    await openReader(makeSession(), pdf);
    await waitFor(() => expect(pdf.getOutline).toHaveBeenCalledTimes(1));
    await waitForInitialJump();

    expect(screen.queryByRole('button', { name: EPUB_LABELS.toc })).not.toBeInTheDocument();
    // Pressing T does nothing either.
    press('t');
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.toc })).not.toBeInTheDocument();
  });

  it('shows the Sumário button, with its nested entries, when the PDF has an outline', async () => {
    const pdf = makePdf(300, { outline: OUTLINE, destinations: DESTINATIONS });
    await openReader(makeSession(), pdf);

    await screen.findByRole('button', { name: EPUB_LABELS.toc });
    expect(pdf.getOutline).toHaveBeenCalledTimes(1);

    const sheet = openOutline();
    expect(within(sheet).getByRole('button', { name: 'Parte I' })).toBeDisabled();
    expect(within(sheet).getByRole('button', { name: 'Capítulo 2' })).toBeEnabled();
    expect(within(sheet).getByRole('button', { name: 'Capítulo 150' })).toBeEnabled();
    // Nothing is resolved up front.
    expect(pdf.getDestination).not.toHaveBeenCalled();
    expect(pdf.getPageIndex).not.toHaveBeenCalled();
  });

  it('scrolls to the page of a nested entry and closes the panel', async () => {
    const pdf = makePdf(300, { outline: OUTLINE, destinations: DESTINATIONS });
    await openReader(makeSession(), pdf);
    await screen.findByRole('button', { name: EPUB_LABELS.toc });
    await waitForInitialJump();
    vi.mocked(window.scrollTo).mockClear();

    const sheet = openOutline();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Capítulo 2' }));

    await waitFor(() => expect(window.scrollTo).toHaveBeenCalled());
    expect(pdf.getDestination).toHaveBeenCalledWith('cap2');
    expect(pdf.getPageIndex).toHaveBeenCalledWith({ num: 7, gen: 0 });
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.toc })).not.toBeInTheDocument();
    await waitFor(() => expect(pageIndicator(50)).toBeInTheDocument());
  });

  describe('slow destinations', () => {
    const SLOW_OUTLINE = [
      { title: 'Lento', dest: 'slow', url: null, items: [] },
      { title: 'Rápido', dest: 'fast', url: null, items: [] },
    ];

    /** `slow` resolves when told to (to page 50); `fast` resolves at once (to page 20). */
    function makeSlowPdf() {
      const pdf = makePdf(300, { outline: SLOW_OUTLINE });
      let resolveSlow: (destination: unknown[]) => void = () => undefined;
      const slow = new Promise<unknown[]>((resolve) => {
        resolveSlow = resolve;
      });
      pdf.getDestination.mockImplementation(async (name: string) =>
        name === 'slow' ? slow : [19, { name: 'Fit' }],
      );
      return { pdf, finishSlow: () => resolveSlow([{ num: 7, gen: 0 }, { name: 'XYZ' }]) };
    }

    const settle = (): Promise<void> =>
      act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });

    it('only the last click acts when the first destination resolves last', async () => {
      const { pdf, finishSlow } = makeSlowPdf();
      await openReader(makeSession(), pdf);
      await screen.findByRole('button', { name: EPUB_LABELS.toc });
      await waitForInitialJump();

      const sheet = openOutline();
      fireEvent.click(within(sheet).getByRole('button', { name: 'Lento' }));
      fireEvent.click(within(sheet).getByRole('button', { name: 'Rápido' }));
      await waitFor(() => expect(pageIndicator(20)).toBeInTheDocument());
      expect(screen.queryByRole('dialog', { name: EPUB_LABELS.toc })).not.toBeInTheDocument();

      finishSlow();
      await settle();

      // The late answer is dropped: no scroll to page 50, and page 50 is never reached.
      expect(pageIndicator(20)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: PDF_LABELS.pageIndicator(50, 300) })).toBeNull();
      expect(pdf.getPage).not.toHaveBeenCalledWith(50);
    });

    it('ignores a destination that resolves after the reader is gone', async () => {
      const { pdf, finishSlow } = makeSlowPdf();
      const { unmount } = await openReader(makeSession(), pdf);
      await screen.findByRole('button', { name: EPUB_LABELS.toc });
      await waitForInitialJump();

      fireEvent.click(within(openOutline()).getByRole('button', { name: 'Lento' }));
      unmount();
      vi.mocked(window.scrollTo).mockClear();

      finishSlow();
      await settle();

      expect(window.scrollTo).not.toHaveBeenCalled();
    });
  });

  it('highlights, once reached, the section the reader is in', async () => {
    const pdf = makePdf(300, { outline: OUTLINE, destinations: DESTINATIONS });
    await openReader(makeSession(), pdf);
    await screen.findByRole('button', { name: EPUB_LABELS.toc });
    await waitForInitialJump();

    // Nothing is known before an entry is resolved.
    expect(within(openOutline()).queryByRole('button', { current: true })).not.toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Capítulo 150' }),
    );
    await waitFor(() => expect(pageIndicator(150)).toBeInTheDocument());

    const sheet = openOutline();
    expect(within(sheet).getByRole('button', { name: 'Capítulo 150' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(within(sheet).getByRole('button', { name: 'Capítulo 2' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('disables an entry whose destination does not resolve', async () => {
    const pdf = makePdf(300, { outline: OUTLINE, destinations: DESTINATIONS });
    await openReader(makeSession(), pdf);
    await screen.findByRole('button', { name: EPUB_LABELS.toc });

    const sheet = openOutline();
    const broken = within(sheet).getByRole('button', { name: 'Destino quebrado' });
    expect(broken).toBeEnabled();
    fireEvent.click(broken);

    await waitFor(() =>
      expect(within(sheet).getByRole('button', { name: 'Destino quebrado' })).toBeDisabled(),
    );
    // The panel stays open: nothing was reached.
    expect(screen.getByRole('dialog', { name: EPUB_LABELS.toc })).toBeInTheDocument();
  });

  describe('URL entries', () => {
    let openSpy: Mock;

    beforeEach(() => {
      openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    });

    async function clickUrlEntry(): Promise<void> {
      const pdf = makePdf(300, { outline: OUTLINE, destinations: DESTINATIONS });
      await openReader(makeSession(), pdf);
      await screen.findByRole('button', { name: EPUB_LABELS.toc });
      fireEvent.click(within(openOutline()).getByRole('button', { name: 'Site da biblioteca' }));
      await screen.findByRole('button', { name: EPUB_LABELS.openLink });
    }

    it('asks first, and opens the link with noopener,noreferrer only after confirming', async () => {
      await clickUrlEntry();
      expect(screen.getByText('example.org')).toBeInTheDocument();
      expect(openSpy).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: EPUB_LABELS.openLink }));

      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(openSpy).toHaveBeenCalledWith(
        'https://example.org/ref',
        '_blank',
        'noopener,noreferrer',
      );
      expect(screen.queryByRole('button', { name: EPUB_LABELS.openLink })).not.toBeInTheDocument();
    });

    it('opens nothing when the dialog is cancelled', async () => {
      await clickUrlEntry();

      fireEvent.click(screen.getByRole('button', { name: EPUB_LABELS.cancel }));

      expect(openSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: EPUB_LABELS.openLink })).not.toBeInTheDocument();
    });

    it('closes the dialog on Esc, before the panel and before leaving', async () => {
      await clickUrlEntry();

      press('Escape');
      expect(screen.queryByRole('button', { name: EPUB_LABELS.openLink })).not.toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: EPUB_LABELS.toc })).toBeInTheDocument();
      expect(pathOf()).toBe('/ler/atual');
      expect(openSpy).not.toHaveBeenCalled();
    });
  });
});

describe('HUD', () => {
  it('toggles on a click on the page area', async () => {
    await openReader(makeSession(), makePdf(3));
    const stage = screen.getByRole('region', { name: PDF_LABELS.document });
    expect(chipsHidden()).toBe(false);

    fireEvent.click(stage);
    expect(chipsHidden()).toBe(true);

    fireEvent.click(stage);
    expect(chipsHidden()).toBe(false);
  });

  it('does not toggle while text is selected', async () => {
    await openReader(makeSession(), makePdf(3));
    const stage = screen.getByRole('region', { name: PDF_LABELS.document });
    const getSelection = vi.spyOn(window, 'getSelection').mockReturnValue({
      isCollapsed: false,
      toString: () => 'trecho copiado',
    } as unknown as Selection);

    fireEvent.click(stage);
    expect(chipsHidden()).toBe(false);

    getSelection.mockReturnValue({ isCollapsed: true, toString: () => '' } as unknown as Selection);
    fireEvent.click(stage);
    expect(chipsHidden()).toBe(true);
  });

  it('does not toggle when the click lands on a button inside the page area', async () => {
    await openReader(makeSession(), makePdf(3));
    const stage = screen.getByRole('region', { name: PDF_LABELS.document });
    const button = document.createElement('button');
    button.textContent = 'controle';
    stage.append(button);

    fireEvent.click(button);

    expect(chipsHidden()).toBe(false);
  });

  it('toggles with X', async () => {
    await openReader(makeSession(), makePdf(3));

    press('x');
    expect(chipsHidden()).toBe(true);
    press('X');
    expect(chipsHidden()).toBe(false);
  });

  it('has no controls for features the PDF reader does not have', async () => {
    await openReader(makeSession(), makePdf(3));

    expect(screen.queryByRole('button', { name: READER_LABELS.settings })).not.toBeInTheDocument();
  });
});

describe('keyboard', () => {
  const fitPercent = effectivePercent(zoomScale(FIT_WIDTH, PAGE_WIDTH, VIEWPORT_WIDTH));

  function zoomedInPercent(): number {
    const next = zoomIn(FIT_WIDTH, fitPercent);
    if (next.mode !== 'percent') throw new Error('zoomIn must leave fit-width');
    return next.percent;
  }

  it('+ zooms in and 0 goes back to "Ajustar à largura"', async () => {
    await openReader(makeSession(), makePdf(3));
    await waitForInitialJump();
    expect(screen.getByRole('button', { name: PDF_LABELS.fitWidthFull })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    press('+');
    const percent = zoomedInPercent();
    expect(screen.getByRole('button', { name: PDF_LABELS.zoomReset(percent) })).toBeInTheDocument();

    press('0');
    expect(screen.getByRole('button', { name: PDF_LABELS.fitWidthFull })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('− zooms out from the fit-width size', async () => {
    await openReader(makeSession(), makePdf(3));
    await waitForInitialJump();

    press('-');

    const labelled = screen.getAllByRole('button', { name: /^Zoom em \d+ %/ });
    expect(labelled).toHaveLength(1);
    const percent = Number(/(\d+) %/.exec(labelled[0]!.getAttribute('aria-label') ?? '')?.[1]);
    expect(percent).toBeLessThan(fitPercent);
  });

  it('the zoom buttons and the label do the same as the keys', async () => {
    await openReader(makeSession(), makePdf(3));
    await waitForInitialJump();

    fireEvent.click(screen.getByRole('button', { name: PDF_LABELS.zoomIn }));
    const percent = zoomedInPercent();
    fireEvent.click(screen.getByRole('button', { name: PDF_LABELS.zoomReset(percent) }));

    expect(screen.getByRole('button', { name: PDF_LABELS.fitWidthFull })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('PageDown, PageUp, End and Home move between pages', async () => {
    await openReader(makeSession(), makePdf(300));
    await waitForInitialJump();

    press('PageDown');
    await waitFor(() => expect(pageIndicator(2)).toBeInTheDocument());

    press('PageUp');
    await waitFor(() => expect(pageIndicator(1)).toBeInTheDocument());

    press('End');
    await waitFor(() => expect(pageIndicator(300)).toBeInTheDocument());

    press('Home');
    await waitFor(() => expect(pageIndicator(1)).toBeInTheDocument());
  });

  it('leaves arrows and Space to the native scroll', async () => {
    await openReader(makeSession(), makePdf(300));
    await waitForInitialJump();
    vi.mocked(window.scrollTo).mockClear();

    for (const key of ['ArrowDown', 'ArrowUp', ' ']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('Esc closes the open panel first, then goes back to the work', async () => {
    const session = makeSession();
    await openReader(session, makePdf(300, { outline: OUTLINE, destinations: DESTINATIONS }));
    await screen.findByRole('button', { name: EPUB_LABELS.toc });

    press('t');
    expect(screen.getByRole('dialog', { name: EPUB_LABELS.toc })).toBeInTheDocument();

    press('Escape');
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.toc })).not.toBeInTheDocument();
    expect(pathOf()).toBe('/ler/atual');

    press('Escape');
    await waitFor(() => expect(pathOf()).toBe(workPath(session.work.id)));
  });

  it('T toggles the outline, C the files and ? the shortcuts, one panel at a time', async () => {
    await openReader(makeSession(), makePdf(300, { outline: OUTLINE, destinations: DESTINATIONS }));
    await screen.findByRole('button', { name: EPUB_LABELS.toc });

    press('c');
    expect(screen.getByRole('dialog', { name: READER_LABELS.files })).toBeInTheDocument();

    press('t');
    expect(screen.queryByRole('dialog', { name: READER_LABELS.files })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: EPUB_LABELS.toc })).toBeInTheDocument();

    press('t');
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.toc })).not.toBeInTheDocument();
  });

  it('ignores the files key with a single file', async () => {
    await openReader(makeSession({ fileCount: 1 }), makePdf(3));

    press('c');

    expect(screen.queryByRole('dialog', { name: READER_LABELS.files })).not.toBeInTheDocument();
  });

  it('ignores modifier combinations', async () => {
    await openReader(makeSession(), makePdf(3));

    fireEvent.keyDown(document.body, { key: 'x', ctrlKey: true });

    expect(chipsHidden()).toBe(false);
  });

  it('ignores every key typed in the page input, Esc included', async () => {
    await openReader(makeSession(), makePdf(300));
    await waitForInitialJump();

    fireEvent.click(pageIndicator(1));
    const input = screen.getByRole('textbox', { name: PDF_LABELS.pageInput });
    expect(input).toHaveFocus();

    for (const key of ['x', '+', '0', 'PageDown', 'End', 'f']) fireEvent.keyDown(input, { key });
    expect(chipsHidden()).toBe(false);
    expect(screen.getByRole('button', { name: PDF_LABELS.fitWidthFull })).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(pathOf()).toBe('/ler/atual');
    // The input is closed again and the page did not move.
    expect(pageIndicator(1)).toBeInTheDocument();
  });

  it('jumps with the page input (Enter inside 1..N)', async () => {
    await openReader(makeSession(), makePdf(300));
    await waitForInitialJump();

    fireEvent.click(pageIndicator(1));
    const input = screen.getByRole('textbox', { name: PDF_LABELS.pageInput });
    fireEvent.change(input, { target: { value: '120' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(pageIndicator(120)).toBeInTheDocument());
  });
});

describe('fullscreen', () => {
  function stubFullscreen(enabled: boolean) {
    const requestFullscreen = vi.fn(async () => undefined);
    const exitFullscreen = vi.fn(async () => undefined);
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: enabled });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    });
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreen,
    });
    return { requestFullscreen, exitFullscreen };
  }

  afterEach(() => {
    Reflect.deleteProperty(document, 'fullscreenEnabled');
    Reflect.deleteProperty(document, 'fullscreenElement');
    Reflect.deleteProperty(document.documentElement, 'requestFullscreen');
    Reflect.deleteProperty(document, 'exitFullscreen');
  });

  it('F and the button request fullscreen on the document element', async () => {
    const { requestFullscreen } = stubFullscreen(true);
    await openReader(makeSession(), makePdf(3));

    press('f');
    expect(requestFullscreen).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: READER_LABELS.fullscreen }));
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
  });

  it('swallows a refusal', async () => {
    const { requestFullscreen } = stubFullscreen(true);
    requestFullscreen.mockRejectedValueOnce(new Error('denied'));
    await openReader(makeSession(), makePdf(3));

    press('f');
    await Promise.resolve();

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(chipsHidden()).toBe(false);
  });

  it('is hidden, and F does nothing, when the browser does not support it', async () => {
    const { requestFullscreen } = stubFullscreen(false);
    await openReader(makeSession(), makePdf(3));

    expect(
      screen.queryByRole('button', { name: READER_LABELS.fullscreen }),
    ).not.toBeInTheDocument();
    press('f');
    expect(requestFullscreen).not.toHaveBeenCalled();
  });
});

describe('end of file', () => {
  it('offers the next file after the last page', async () => {
    const session = makeSession({ fileCount: 2 });
    await openReader(session, makePdf(2));
    await waitForInitialJump();
    // The end card is virtualized like the pages: it mounts once the end is in range.
    expect(screen.queryByRole('link', { name: READER_LABELS.readNext })).not.toBeInTheDocument();
    press('End');

    const nextLink = await screen.findByRole('link', { name: READER_LABELS.readNext });
    expect(nextLink).toHaveAttribute('href', `/ler/${session.files[1]!.id}`);
    expect(screen.getByText(READER_LABELS.nextUp(session.files[1]!.label))).toBeInTheDocument();
    // It never steals the focus.
    expect(nextLink).not.toHaveFocus();
  });

  it('finishes the work after the last file', async () => {
    const session = makeSession({ fileCount: 2, fileIndex: 1 });
    await openReader(session, makePdf(2));
    await waitForInitialJump();
    press('End');

    expect(await screen.findByText(READER_LABELS.finishedWork)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: READER_LABELS.readNext })).not.toBeInTheDocument();
  });
});

describe('switching files', () => {
  it('never writes the previous file’s page into the next one', async () => {
    const work = makeWork();
    const files = [makeFile(work.id, 1), makeFile(work.id, 2)];
    const sessionA = sessionOf(work, files, 0, { 0: 1, 1: 3 });
    const sessionB = sessionOf(work, files, 1, { 0: 1, 1: 3 });
    await seed(sessionA);
    mockOpen(makePdf(300));
    mockOpen(makePdf(300));

    const view = render(<Harness session={sessionA} />);
    await screen.findByTestId('pdf-hud-chips');
    await waitForInitialJump();
    expect(savedCalls()).toEqual([{ workFileId: files[0]!.id, pageNumber: 1 }]);

    // From here on, the 1 s debounce is under test control.
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
    });
    // A few frames, far short of the 1 s debounce.
    const frames = async (): Promise<void> => {
      for (let frame = 0; frame < 4; frame += 1) {
        await act(async () => {
          vi.advanceTimersByTime(20);
        });
      }
    };
    press('PageDown');
    await frames();
    expect(pageIndicator(2)).toBeInTheDocument();
    press('PageDown');
    await frames();
    expect(pageIndicator(3)).toBeInTheDocument();
    // Page 3 is scheduled, not saved yet.
    expect(savedCalls()).toHaveLength(1);

    view.rerender(<Harness session={sessionB} />);

    // Leaving flushes what was pending, with the id captured when it was scheduled.
    expect(savedCalls()).toEqual([
      { workFileId: files[0]!.id, pageNumber: 1 },
      { workFileId: files[0]!.id, pageNumber: 3 },
    ]);

    // The old timer is gone: nothing fires later, whatever the new file does.
    vi.advanceTimersByTime(5000);
    expect(savedCalls()).toHaveLength(2);

    vi.useRealTimers();
    await waitFor(() => expect(savedCalls()).toHaveLength(3));
    // The new file opens on its own saved page (3) and saves under its own id.
    expect(savedCalls()[2]).toEqual({ workFileId: files[1]!.id, pageNumber: 3 });
    for (const call of savedCalls()) {
      const own = call.workFileId === files[0]!.id;
      expect(own ? [1, 3] : [3]).toContain(call.pageNumber);
    }
  });
});

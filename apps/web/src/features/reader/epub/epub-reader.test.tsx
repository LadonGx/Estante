import { readFileSync } from 'node:fs';
import path from 'node:path';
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
import { ZipReader } from '@zip.js/zip.js';
import {
  DEFAULT_READER_SETTINGS,
  newId,
  type Progress,
  type ReaderSettings,
  type Work,
  type WorkFile,
  defaultWorkFields,
} from '@estante/shared';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { workPath } from '../../../app/routes';
import { mockViewport } from '../../../app/test-utils';
import {
  EPUB_LABELS,
  FEEDBACK_LABELS,
  READER_CONTROLS_LABELS,
  READER_ERROR_LABELS,
  READER_LABELS,
} from '../../../constants/labels';
import { initAppSettings } from '../../../data/app-settings-init';
import { setFileStore } from '../../../data/file-store';
import { MemoryFileStore } from '../../../data/file-store/memory-file-store';
import { appSettingsRepo, progressRepo, type ReaderSession } from '../../../data/repos';
import type { View } from '../../../vendor/foliate-js/view.js';
import { EpubReader } from './epub-reader';
import { createBookView } from './open-book';
import { columnWidthPx } from './text-styles';
import { EPUB_PROGRESS_DEBOUNCE_MS } from './use-epub-progress';

/** The reader tells failures through toasts. */
const render = (ui: ReactElement) => renderBare(ui, { wrapper: ToastProvider });

const fonts = vi.hoisted(() => ({
  urls: {
    literataNormal: 'blob:test-literata-normal',
    literataItalic: 'blob:test-literata-italic',
    jakartaNormal: 'blob:test-jakarta-normal',
    jakartaItalic: 'blob:test-jakarta-italic',
  },
}));

// `createBookView` is the seam: the real foliate view needs layout, which jsdom does not have.
vi.mock('./open-book', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./open-book')>();
  return { ...actual, createBookView: vi.fn() };
});

// No network and no canvas: 1 ch = fontSize% / 10 px, whatever the font.
vi.mock('./book-fonts', () => ({
  loadBookFonts: vi.fn(async () => fonts.urls),
  measureChWidthPx: vi.fn((_font: string, fontSizePercent: number) => fontSizePercent / 10),
}));

const NOW = '2026-01-01T12:00:00.000Z';
const HASH = '0'.repeat(64);
const CFI = 'epubcfi(/6/4[chap01]!/4/2/1:0)';

// ---------------------------------------------------------------------------------------------
// Fake foliate view: an element with the surface the reader touches.
// ---------------------------------------------------------------------------------------------

function makeFakeView(opts: { fixed?: boolean } = {}) {
  const atEndRead = vi.fn();
  let atEnd = false;
  // An event target: the reader hears why the book moved from the renderer.
  const renderer = Object.assign(new EventTarget(), {
    scrollToAnchor: vi.fn<(anchor: unknown) => Promise<void>>(async () => undefined),
    setStyles: vi.fn(),
    setAttribute: vi.fn(),
    firstSection: vi.fn(async () => undefined),
    lastSection: vi.fn(async () => undefined),
    goTo: vi.fn<(target: { index: number; anchor?: unknown }) => Promise<void>>(
      async () => undefined,
    ),
  });
  // Defined here: `Object.assign` would copy the value of a getter, not the getter.
  Object.defineProperty(renderer, 'atEnd', {
    get: () => {
      atEndRead();
      return atEnd;
    },
    set: (value: boolean) => {
      atEnd = value;
    },
  });
  const element = document.createElement('div');
  const fake = Object.assign(element, {
    renderer: renderer as typeof renderer & { atEnd: boolean },
    lastLocation: null as Record<string, unknown> | null,
    getSectionFractions: vi.fn(() => [0, 0.5, 1]),
    goToFraction: vi.fn<(fraction: number) => Promise<void>>(async () => undefined),
    isFixedLayout: opts.fixed ?? false,
    atEndRead,
    open: vi.fn<(book: unknown) => Promise<void>>(async () => undefined),
    init: vi.fn<(options: { lastLocation?: string }) => Promise<void>>(async () => undefined),
    close: vi.fn(),
    // The view answers with what it resolved, and `undefined` when the jump failed.
    goTo: vi.fn<(target: string | number) => Promise<unknown>>(async () => ({ index: 0 })),
    goLeft: vi.fn(async () => undefined),
    goRight: vi.fn(async () => undefined),
    next: vi.fn(async () => undefined),
    prev: vi.fn(async () => undefined),
    resolveNavigation: vi.fn<
      (target: string | number) => { index: number; anchor: unknown } | null | undefined
    >(() => ({ index: 0, anchor: undefined })),
  });
  return fake;
}

type FakeView = ReturnType<typeof makeFakeView>;

// ---------------------------------------------------------------------------------------------
// Data: a session built by hand, real EPUB fixtures in an in-memory file store.
// ---------------------------------------------------------------------------------------------

function makeWork(): Work {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    title: 'Caderno do Farol',
    sortTitle: 'caderno do farol',
    seriesKey: null,
    kind: 'book',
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
    fileName: `livro-${index}.epub`,
    format: 'epub',
    originalFormat: 'epub',
    sizeBytes: 2048,
    sourceSha256: HASH,
    sha256: HASH,
    storageKey: `files/livro-${index}.epub`,
    coverKey: null,
    label: `Vol. ${index}`,
    title: null,
    number: index,
    volume: index,
    sortIndex: index,
    pageCount: null,
    importedAt: NOW,
  };
}

function makeSettings(workId: string, text: Partial<ReaderSettings['text']>): ReaderSettings {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    workId,
    visual: { ...DEFAULT_READER_SETTINGS.visual },
    text: { ...DEFAULT_READER_SETTINGS.text, ...text },
  };
}

function makeProgress(session: ReaderSession, locator: Progress['locator']): Progress {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    workId: session.work.id,
    workFileId: session.file.id,
    locator,
    fraction: 0.5,
    completed: locator === null,
    lastReadAt: NOW,
  };
}

function makeSession(
  opts: {
    fileCount?: number;
    locator?: Progress['locator'];
    text?: Partial<ReaderSettings['text']>;
  } = {},
): ReaderSession {
  const work = makeWork();
  const files = Array.from({ length: opts.fileCount ?? 2 }, (_, index) =>
    makeFile(work.id, index + 1),
  );
  const session: ReaderSession = {
    work,
    files,
    file: files[0]!,
    progress: [],
    readerSettings: opts.text ? makeSettings(work.id, opts.text) : null,
  };
  if (opts.locator !== undefined) session.progress = [makeProgress(session, opts.locator)];
  return session;
}

function fixture(name: string): File {
  const bytes = readFileSync(path.resolve(__dirname, '__fixtures__', name));
  return new File([new Uint8Array(bytes)], name);
}

function importFixture(name: string): File {
  const bytes = readFileSync(path.resolve(__dirname, '..', '..', 'import', '__fixtures__', name));
  return new File([new Uint8Array(bytes)], name);
}

// ---------------------------------------------------------------------------------------------
// Rendering and events
// ---------------------------------------------------------------------------------------------

let store: MemoryFileStore;
let fake: FakeView;
let recordSpy: Mock;
const frames: HTMLIFrameElement[] = [];
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(() => {
  mockViewport(true);
  store = new MemoryFileStore();
  setFileStore(store);
  fake = makeFakeView();
  vi.mocked(createBookView).mockImplementation(async () => fake as unknown as View);
  recordSpy = vi.spyOn(progressRepo, 'recordReadingSession').mockResolvedValue(undefined);
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  for (const frame of frames.splice(0)) frame.remove();
  setFileStore(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

function PathProbe(): ReactElement {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

function Harness({ session }: { session: ReaderSession }): ReactElement {
  return (
    <MemoryRouter initialEntries={['/ler/atual']}>
      <EpubReader session={session} />
      <PathProbe />
    </MemoryRouter>
  );
}

async function openReader(
  session: ReaderSession,
  opts: { blob?: File; setup?: (view: FakeView) => void } = {},
) {
  await store.put(session.file.storageKey, opts.blob ?? importFixture('book.epub'));
  opts.setup?.(fake);
  const utils = render(<Harness session={session} />);
  await screen.findByRole('toolbar', { name: READER_CONTROLS_LABELS.tools });
  return {
    ...utils,
    rerenderWith: (next: ReaderSession) => utils.rerender(<Harness session={next} />),
  };
}

function chipsHidden(): boolean {
  return screen.getByTestId('reader-controls').getAttribute('aria-hidden') === 'true';
}

/** A section document from another realm (a real iframe), announced by the view's `load` event. */
function loadBookDocument(
  html = '<p id="p">Texto do livro</p><a id="a" href="#x">link</a><input id="i" type="text">',
): Document {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  frames.push(frame);
  const doc = frame.contentDocument!;
  doc.body.innerHTML = html;
  act(() => {
    fake.dispatchEvent(new CustomEvent('load', { detail: { doc, index: 0 } }));
  });
  return doc;
}

function pressInBook(doc: Document, key: string, target?: Element): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => {
    (target ?? doc.body).dispatchEvent(event);
  });
  return event;
}

function pressInApp(key: string): void {
  fireEvent.keyDown(document.body, { key });
}

function clickInBook(doc: Document, xRatio: number, target?: Element): void {
  const width = doc.defaultView!.innerWidth;
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    clientX: Math.round(width * xRatio),
  });
  act(() => {
    (target ?? doc.body).dispatchEvent(event);
  });
}

/** As `view.js` does: `lastLocation` first, then the renderer's event, which says why. */
function relocate(detail: Record<string, unknown>, reason = 'page'): void {
  act(() => {
    fake.lastLocation = detail;
    fake.renderer.dispatchEvent(new CustomEvent('relocate', { detail: { reason } }));
  });
}

/** The accessible name of a contents row goes on after its title. */
const startsWith = (label: string): RegExp =>
  new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

const pathOf = (): string => screen.getByTestId('path').textContent ?? '';

function bookOpenedByTheView() {
  const [book] = fake.open.mock.calls[0] as [
    { toc?: Array<{ href: string; label: string }>; dir?: string },
  ];
  return book;
}

// ---------------------------------------------------------------------------------------------

describe('opening and restoring', () => {
  it('opens the saved CFI', async () => {
    const session = makeSession({ locator: { type: 'epub', cfi: CFI, fraction: 0.4 } });

    await openReader(session);

    expect(fake.open).toHaveBeenCalledTimes(1);
    expect(fake.init).toHaveBeenCalledTimes(1);
    expect(fake.init).toHaveBeenCalledWith({ lastLocation: CFI });
    expect(fake.goTo).not.toHaveBeenCalled();
  });

  it.each([
    ['a new file', undefined],
    ['a finished file (locator null)', null],
    ['a position of another format', { type: 'cbz', pageIndex: 3, total: 10 } as const],
  ])('opens at the start for %s', async (_name, locator) => {
    await openReader(makeSession({ locator }));

    expect(fake.init).toHaveBeenCalledTimes(1);
    expect(fake.init).toHaveBeenCalledWith({});
  });

  it('opens at the start, with no error, when the saved CFI does not resolve', async () => {
    fake.resolveNavigation.mockReturnValue({ index: -1, anchor: undefined });

    await openReader(makeSession({ locator: { type: 'epub', cfi: CFI, fraction: 0.4 } }));

    expect(fake.resolveNavigation).toHaveBeenCalledWith(CFI);
    expect(fake.init).toHaveBeenCalledTimes(1);
    expect(fake.init).toHaveBeenCalledWith({});
    expect(screen.queryByText(READER_ERROR_LABELS.corruptTitle)).not.toBeInTheDocument();
  });

  it('opens at the start, with no error, when the CFI cannot even be parsed', async () => {
    fake.resolveNavigation.mockReturnValue(undefined);

    await openReader(makeSession({ locator: { type: 'epub', cfi: 'lixo', fraction: 0.4 } }));

    expect(fake.init).toHaveBeenCalledWith({});
  });

  it('opens at the start, with no error, when a saved string is no CFI (resolves to null)', async () => {
    fake.resolveNavigation.mockReturnValue(null);

    await openReader(makeSession({ locator: { type: 'epub', cfi: 'lixo', fraction: 0.4 } }));

    expect(fake.init).toHaveBeenCalledTimes(1);
    expect(fake.init).toHaveBeenCalledWith({});
    expect(screen.queryByText(READER_ERROR_LABELS.corruptTitle)).not.toBeInTheDocument();
    expect(screen.getByTestId('reader-controls')).toBeInTheDocument();
  });

  it('opens at the start, with no error, when resolving the saved CFI throws', async () => {
    fake.resolveNavigation.mockImplementation(() => {
      throw new Error('bad cfi');
    });

    await openReader(makeSession({ locator: { type: 'epub', cfi: CFI, fraction: 0.4 } }));

    expect(fake.init).toHaveBeenCalledTimes(1);
    expect(fake.init).toHaveBeenCalledWith({});
    expect(screen.queryByText(READER_ERROR_LABELS.corruptTitle)).not.toBeInTheDocument();
    expect(screen.getByTestId('reader-controls')).toBeInTheDocument();
  });

  it('falls back to the first section, with no error, when restoring throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fake.init.mockRejectedValueOnce(new Error('could not display the anchor'));

    await openReader(makeSession({ locator: { type: 'epub', cfi: CFI, fraction: 0.4 } }));

    expect(fake.init).toHaveBeenCalledTimes(1);
    expect(fake.init).toHaveBeenCalledWith({ lastLocation: CFI });
    expect(fake.goTo).toHaveBeenCalledWith(0);
    expect(warn).toHaveBeenCalled();
    expect(screen.queryByText(READER_ERROR_LABELS.corruptTitle)).not.toBeInTheDocument();
    expect(screen.getByTestId('reader-controls')).toBeInTheDocument();
  });

  it('shows the HUD on open', async () => {
    await openReader(makeSession());

    expect(chipsHidden()).toBe(false);
    expect(screen.getByText('Caderno do Farol')).toBeInTheDocument();
  });

  it('installs the security hooks on the book before handing it to the view', async () => {
    await openReader(makeSession());

    const book = bookOpenedByTheView() as unknown as { transformTarget: EventTarget };
    const detail = { type: 'application/javascript', isScript: true, allow: true };
    book.transformTarget.dispatchEvent(new CustomEvent('load', { detail }));
    expect(detail.allow).toBe(false);
  });

  it('shows the TOC of the book in the drawer and goes to the chosen entry', async () => {
    await openReader(makeSession());
    const [first] = bookOpenedByTheView().toc ?? [];

    pressInApp('t');
    const drawer = screen.getByRole('navigation', { name: EPUB_LABELS.toc });
    fireEvent.click(within(drawer).getByRole('button', { name: startsWith(first!.label) }));

    expect(fake.goTo).toHaveBeenCalledWith(first!.href);
    await waitFor(() =>
      expect(screen.queryByRole('navigation', { name: EPUB_LABELS.toc })).not.toBeInTheDocument(),
    );
  });

  it('has no contents button for a book without a TOC: T does nothing, the top says the percent', async () => {
    await openReader(makeSession(), { blob: fixture('no-toc.epub') });

    relocate({ cfi: CFI, fraction: 0.42, section: { current: 0, total: 2 } });
    // With the bar up the rail is up too: the missing button is not a missing rail.
    await screen.findByRole('slider', { name: READER_CONTROLS_LABELS.bookBar });
    pressInApp('t');

    expect(screen.queryByRole('navigation', { name: EPUB_LABELS.toc })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: EPUB_LABELS.toc })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: READER_CONTROLS_LABELS.nextEntry }),
    ).not.toBeInTheDocument();
    // In the pill of the top and in the label of the bar.
    expect(screen.getAllByText('42%').length).toBeGreaterThan(0);
  });

  it('marks the current chapter and shows where the reader is from the relocate event', async () => {
    await openReader(makeSession());
    const toc = bookOpenedByTheView().toc ?? [];
    const [first] = toc;

    relocate({ cfi: CFI, fraction: 0.42, section: { current: 0, total: 2 }, tocItem: first });

    expect(
      screen.getByRole('button', {
        name: READER_CONTROLS_LABELS.openContents({ position: 1, title: first!.label }, toc.length),
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('slider', { name: READER_CONTROLS_LABELS.bookBar }),
    ).toHaveAttribute('aria-valuenow', '42');

    pressInApp('t');
    expect(
      within(screen.getByRole('navigation', { name: EPUB_LABELS.toc })).getByRole('button', {
        name: startsWith(first!.label),
      }),
    ).toHaveAttribute('aria-current', 'true');
  });
});

describe('a section that does not open (spec 12)', () => {
  interface OpenedBook {
    sections: Array<{ load(): Promise<string | null>; linear?: string }>;
    transformTarget: EventTarget;
  }

  /** Opens the book, then breaks the loading of its second section. */
  async function openWithBrokenSection() {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // Two chapters.
    const utils = await openReader(makeSession(), { blob: fixture('no-toc.epub') });
    const [book] = fake.open.mock.calls[0] as unknown as [OpenedBook];
    expect(book.sections).toHaveLength(2);
    book.transformTarget.addEventListener('data', (event) => {
      (event as CustomEvent<{ data: Promise<string> }>).detail.data = Promise.reject(
        new Error('broken section'),
      );
    });
    // The placeholder page: jsdom cannot make an object URL of its own Blob.
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:unavailable-page');
    await act(async () => {
      await book.sections[1]!.load();
    });
    relocate({ section: { current: 1 }, fraction: 0.5, cfi: 'epubcfi(/6/6!/4)' });
    return { ...utils, book };
  }

  const title = READER_ERROR_LABELS.pageTitle(2);

  it('keeps the reader open and does not save that position', async () => {
    const { unmount } = await openWithBrokenSection();

    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByTestId('reader-controls')).toBeInTheDocument();
    unmount();

    const locators = recordSpy.mock.calls.map(([input]) => JSON.stringify(input));
    expect(locators.filter((locator) => locator.includes('/6/6'))).toEqual([]);
  });

  it('goes to the end card on "Pular página" of the last section', async () => {
    await openWithBrokenSection();
    const hidden = chipsHidden();

    fireEvent.click(screen.getByRole('button', { name: READER_ERROR_LABELS.skipPage }));

    expect(screen.queryByRole('heading', { name: title })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: READER_LABELS.readNext })).toBeInTheDocument();
    expect(chipsHidden()).toBe(hidden);
  });

  it('loads only that section again on "Tentar de novo": leaves it and comes back', async () => {
    await openWithBrokenSection();
    fake.renderer.goTo.mockClear();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    });

    expect(fake.renderer.goTo.mock.calls.map(([target]) => target.index)).toEqual([0, 1]);
    expect(fake.open).toHaveBeenCalledTimes(1);
  });
});

describe('error screens', () => {
  it('shows "missing" when the blob is not in the store (NotFoundError)', async () => {
    class MissingStore extends MemoryFileStore {
      override async get(): Promise<File> {
        throw new DOMException('A requested file or directory could not be found', 'NotFoundError');
      }
    }
    setFileStore(new MissingStore());
    const session = makeSession();

    render(<Harness session={session} />);

    expect(await screen.findByText(READER_ERROR_LABELS.missingTitle)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: READER_LABELS.backToWork })).toHaveAttribute(
      'href',
      workPath(session.work.id),
    );
    expect(createBookView).not.toHaveBeenCalled();
  });

  it('shows "missing" for a blob smaller than the recorded size', async () => {
    const session = makeSession();
    const blob = importFixture('book.epub');
    session.file.sizeBytes = blob.size + 1;
    await store.put(session.file.storageKey, blob);

    render(<Harness session={session} />);

    expect(await screen.findByText(READER_ERROR_LABELS.missingTitle)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: READER_ERROR_LABELS.reimport })).toBeInTheDocument();
    expect(createBookView).not.toHaveBeenCalled();
  });

  it('shows "cannot open" for any other store error', async () => {
    vi.spyOn(store, 'get').mockRejectedValue(new Error('unreadable'));
    render(<Harness session={makeSession()} />);

    expect(await screen.findByText(READER_ERROR_LABELS.corruptTitle)).toBeInTheDocument();
    expect(screen.queryByText(READER_ERROR_LABELS.missingTitle)).not.toBeInTheDocument();
  });

  it('shows "cannot open" for a broken EPUB and never creates the view', async () => {
    const session = makeSession();
    const broken = new Blob(['this is not an epub']);
    // Complete on disk, only not an EPUB: a smaller blob would count as missing.
    session.file.sizeBytes = broken.size;
    await store.put(session.file.storageKey, broken);

    render(<Harness session={session} />);

    expect(await screen.findByText(READER_ERROR_LABELS.corruptTitle)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: READER_LABELS.backToWork })).toHaveAttribute(
      'href',
      workPath(session.work.id),
    );
    expect(createBookView).not.toHaveBeenCalled();
  });

  it('shows "cannot open" and cleans up when the view fails to open the book', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const closeSpy = vi.spyOn(ZipReader.prototype, 'close');
    fake.open.mockRejectedValueOnce(new Error('bad spine'));
    const session = makeSession();
    await store.put(session.file.storageKey, importFixture('book.epub'));

    render(<Harness session={session} />);

    expect(await screen.findByText(READER_ERROR_LABELS.corruptTitle)).toBeInTheDocument();
    expect(error).toHaveBeenCalled();
    expect(fake.close).toHaveBeenCalled();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});

describe('layout and appearance', () => {
  it('lays the book out in one column with a width in px, and styles it before showing a page', async () => {
    await openReader(makeSession());

    const { renderer } = fake;
    const columnPx = columnWidthPx(DEFAULT_READER_SETTINGS.text.columnWidthCh, 10);
    expect(renderer.setAttribute).toHaveBeenCalledWith('max-column-count', '1');
    expect(renderer.setAttribute).toHaveBeenCalledWith('max-inline-size', `${columnPx}px`);

    expect(renderer.setStyles).toHaveBeenCalledTimes(1);
    const css = String(renderer.setStyles.mock.calls[0]?.[0]);
    expect(css).toContain('font-size: 100%');
    expect(css).toContain(fonts.urls.literataNormal);
    expect(css).toContain('#0A0B0F');

    // Before the first section: the paginator applies its styles to every section it loads.
    expect(renderer.setStyles.mock.invocationCallOrder[0]!).toBeLessThan(
      fake.init.mock.invocationCallOrder[0]!,
    );
    expect(fake.open.mock.invocationCallOrder[0]!).toBeLessThan(
      renderer.setStyles.mock.invocationCallOrder[0]!,
    );
  });

  it('paints the stage with the theme background', async () => {
    const { rerenderWith } = await openReader(makeSession({ text: { theme: 'paper' } }));
    const root = screen.getByTestId('epub-reader');
    expect(root).toHaveStyle({ backgroundColor: '#FAF8F4' });

    rerenderWith(makeSession({ text: { theme: 'oled' } }));
    expect(screen.getByTestId('epub-reader')).toHaveStyle({ backgroundColor: '#000000' });
  });

  it('applies a settings change live: styles and px column width, without reopening', async () => {
    const session = makeSession();
    const { rerenderWith } = await openReader(session);
    const { renderer } = fake;
    renderer.setStyles.mockClear();
    renderer.setAttribute.mockClear();

    rerenderWith({
      ...session,
      readerSettings: makeSettings(session.work.id, {
        theme: 'sepia',
        font: 'sans',
        fontSize: 150,
        columnWidthCh: 60,
      }),
    });

    await waitFor(() => expect(renderer.setStyles).toHaveBeenCalledTimes(1));
    const css = String(renderer.setStyles.mock.calls[0]?.[0]);
    expect(css).toContain('font-size: 150%');
    expect(css).toContain('#F4ECD8');
    expect(css).toContain('Estante Jakarta');
    expect(renderer.setAttribute).toHaveBeenCalledWith(
      'max-inline-size',
      `${columnWidthPx(60, 15)}px`,
    );
    expect(renderer.setAttribute).toHaveBeenCalledWith('max-column-count', '1');
    expect(fake.open).toHaveBeenCalledTimes(1);
    expect(fake.init).toHaveBeenCalledTimes(1);
  });

  it('does not re-style when something other than the text settings changes', async () => {
    const session = makeSession();
    const { rerenderWith } = await openReader(session);
    fake.renderer.setStyles.mockClear();

    rerenderWith({ ...session, progress: [makeProgress(session, null)] });

    expect(fake.renderer.setStyles).not.toHaveBeenCalled();
  });

  it('does not lay the book out again when the progress bar changes', async () => {
    const session = makeSession();
    const { rerenderWith } = await openReader(session);
    const { renderer } = fake;
    renderer.setStyles.mockClear();
    renderer.setAttribute.mockClear();

    for (const progressBar of ['top', 'hidden', null] as const) {
      rerenderWith({
        ...session,
        readerSettings: makeSettings(session.work.id, { progressBar }),
      });
    }

    expect(renderer.setStyles).not.toHaveBeenCalled();
    expect(renderer.setAttribute).not.toHaveBeenCalled();
  });

  it('fixed layout: skips every paginator call, never reads atEnd, hides Aparência', async () => {
    fake = makeFakeView({ fixed: true });
    await openReader(makeSession(), { blob: fixture('fixed-layout.epub') });

    expect(fake.renderer.setStyles).not.toHaveBeenCalled();
    expect(fake.renderer.setAttribute).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: EPUB_LABELS.appearance })).not.toBeInTheDocument();

    pressInApp('s');
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.appearance })).not.toBeInTheDocument();

    relocate({ cfi: CFI, fraction: 0.1, section: { current: 0, total: 3 } });
    const doc = loadBookDocument();
    pressInBook(doc, 'ArrowRight');
    expect(fake.atEndRead).not.toHaveBeenCalled();
    // The stage still follows the theme.
    expect(screen.getByTestId('epub-reader')).toHaveStyle({ backgroundColor: '#0A0B0F' });
  });

  it('reflowable: Aparência is available', async () => {
    await openReader(makeSession());

    expect(screen.getByRole('button', { name: EPUB_LABELS.appearance })).toBeInTheDocument();
  });
});

describe('external links', () => {
  function emitExternalLink(href: string): boolean {
    let notPrevented = true;
    act(() => {
      notPrevented = fake.dispatchEvent(
        new CustomEvent('external-link', {
          detail: { a: document.createElement('a'), href_: href },
          cancelable: true,
        }),
      );
    });
    return notPrevented;
  }

  it('prevents foliate from opening it, asks first, then opens with noopener', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await openReader(makeSession());

    const notPrevented = emitExternalLink('https://exemplo.org/pagina?x=1');

    expect(notPrevented).toBe(false);
    expect(open).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: EPUB_LABELS.externalLinkTitle });
    expect(within(dialog).getByText('exemplo.org')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: EPUB_LABELS.openLink }));

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(
      'https://exemplo.org/pagina?x=1',
      '_blank',
      'noopener,noreferrer',
    );
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.externalLinkTitle })).toBeNull();
  });

  it('opens nothing when the dialog is cancelled', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await openReader(makeSession());
    emitExternalLink('https://exemplo.org/');

    fireEvent.click(screen.getByRole('button', { name: EPUB_LABELS.cancel }));

    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.externalLinkTitle })).toBeNull();
  });

  it('prevents but never offers a link that is not http(s), mailto or tel', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await openReader(makeSession());

    expect(emitExternalLink('javascript:alert(1)')).toBe(false);
    expect(emitExternalLink('data:text/html,<p>x</p>')).toBe(false);

    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.externalLinkTitle })).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('Escape pressed in the book frame closes the dialog and does nothing else', async () => {
    vi.spyOn(window, 'open').mockImplementation(() => null);
    const session = makeSession();
    await openReader(session);
    const doc = loadBookDocument();
    emitExternalLink('https://exemplo.org/');
    expect(screen.getByRole('dialog', { name: EPUB_LABELS.externalLinkTitle })).toBeInTheDocument();

    const event = pressInBook(doc, 'Escape');

    expect(event.defaultPrevented).toBe(true);
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.externalLinkTitle })).toBeNull();
    expect(pathOf()).toBe('/ler/atual');
    expect(window.open).not.toHaveBeenCalled();

    // The next Escape is the usual one: it leaves the reader.
    pressInBook(doc, 'Escape');
    expect(pathOf()).toBe(workPath(session.work.id));
  });

  it('keeps the page keys quiet while the dialog is open', async () => {
    vi.spyOn(window, 'open').mockImplementation(() => null);
    await openReader(makeSession());
    const doc = loadBookDocument();
    emitExternalLink('https://exemplo.org/');

    pressInBook(doc, 'ArrowRight');
    pressInApp('x');

    expect(fake.goRight).not.toHaveBeenCalled();
    expect(chipsHidden()).toBe(false);
  });
});

describe('input inside the book', () => {
  it('keys dispatched on the document of a section turn pages and run the shortcuts', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();

    expect(pressInBook(doc, 'ArrowRight').defaultPrevented).toBe(true);
    expect(fake.goRight).toHaveBeenCalledTimes(1);
    pressInBook(doc, 'ArrowLeft');
    expect(fake.goLeft).toHaveBeenCalledTimes(1);
    pressInBook(doc, ' ');
    expect(fake.next).toHaveBeenCalledTimes(1);
    pressInBook(doc, 'Home');
    expect(fake.renderer.firstSection).toHaveBeenCalledTimes(1);
    pressInBook(doc, 'End');
    expect(fake.renderer.goTo).toHaveBeenCalledTimes(1);

    pressInBook(doc, 'x');
    expect(chipsHidden()).toBe(true);
    pressInBook(doc, 'X');
    expect(chipsHidden()).toBe(false);

    pressInBook(doc, 't');
    expect(screen.getByRole('navigation', { name: EPUB_LABELS.toc })).toBeInTheDocument();
  });

  it('End goes to the last page of the last linear section, not to its first page', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();

    pressInBook(doc, 'End');

    expect(fake.renderer.lastSection).not.toHaveBeenCalled();
    expect(fake.goTo).not.toHaveBeenCalled();
    expect(fake.renderer.goTo).toHaveBeenCalledTimes(1);
    const target = fake.renderer.goTo.mock.calls[0]?.[0];
    expect(target?.index).toBeGreaterThanOrEqual(0);
    expect(typeof target?.anchor).toBe('function');
    expect((target?.anchor as () => number)()).toBe(1);
  });

  it('End on a fixed-layout book goes to the last linear section by index', async () => {
    fake = makeFakeView({ fixed: true });
    // The reader wraps the one of a fixed layout.
    const rendererGoTo = fake.renderer.goTo;
    await openReader(makeSession(), { blob: fixture('fixed-layout.epub') });
    const doc = loadBookDocument();

    pressInBook(doc, 'End');

    expect(rendererGoTo).not.toHaveBeenCalled();
    expect(fake.goTo).toHaveBeenCalledTimes(1);
    expect(fake.goTo).toHaveBeenCalledWith(expect.any(Number));
  });

  it('the same keys work from the app window', async () => {
    await openReader(makeSession());

    pressInApp('ArrowRight');
    pressInApp('ArrowLeft');
    pressInApp(' ');

    expect(fake.goRight).toHaveBeenCalledTimes(1);
    expect(fake.goLeft).toHaveBeenCalledTimes(1);
    expect(fake.next).toHaveBeenCalledTimes(1);

    pressInApp('s');
    expect(screen.getByRole('dialog', { name: EPUB_LABELS.appearance })).toBeInTheDocument();
  });

  it('listens on every section document announced by a load event', async () => {
    await openReader(makeSession());
    const first = loadBookDocument();
    const second = loadBookDocument();

    pressInBook(first, 'ArrowRight');
    pressInBook(second, 'ArrowRight');

    expect(fake.goRight).toHaveBeenCalledTimes(2);
  });

  it('ignores letters typed in a text field of the book, and keys with modifiers', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();

    pressInBook(doc, 'x', doc.getElementById('i')!);
    expect(chipsHidden()).toBe(false);

    const withCtrl = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      ctrlKey: true,
      bubbles: true,
    });
    act(() => {
      doc.body.dispatchEvent(withCtrl);
    });
    expect(fake.goRight).not.toHaveBeenCalled();
  });

  it('leaves a key alone when something already handled it', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();
    const handled = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    doc.addEventListener('keydown', (event) => event.preventDefault(), { capture: true });

    act(() => {
      doc.body.dispatchEvent(handled);
    });

    expect(fake.goRight).not.toHaveBeenCalled();
  });

  it('Space on a focused HUD button does not turn the page', async () => {
    await openReader(makeSession());
    const button = screen.getByRole('button', { name: EPUB_LABELS.toc });

    fireEvent.keyDown(button, { key: ' ' });

    expect(fake.next).not.toHaveBeenCalled();
  });

  it('taps: left third goes left, right third goes right, the center toggles the HUD', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();

    clickInBook(doc, 0.1);
    expect(fake.goLeft).toHaveBeenCalledTimes(1);
    expect(fake.goRight).not.toHaveBeenCalled();

    clickInBook(doc, 0.9);
    expect(fake.goRight).toHaveBeenCalledTimes(1);

    clickInBook(doc, 0.5);
    expect(chipsHidden()).toBe(true);
    clickInBook(doc, 0.5);
    expect(chipsHidden()).toBe(false);
    expect(fake.goLeft).toHaveBeenCalledTimes(1);
    expect(fake.goRight).toHaveBeenCalledTimes(1);
  });

  it('ignores a tap on a link', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();

    clickInBook(doc, 0.1, doc.getElementById('a')!);
    clickInBook(doc, 0.9, doc.getElementById('a')!);
    clickInBook(doc, 0.5, doc.getElementById('a')!);

    expect(fake.goLeft).not.toHaveBeenCalled();
    expect(fake.goRight).not.toHaveBeenCalled();
    expect(chipsHidden()).toBe(false);
  });

  it('ignores a tap while text is selected: selecting never turns the page', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();
    const paragraph = doc.getElementById('p')!;
    const range = doc.createRange();
    range.selectNodeContents(paragraph);
    doc.getSelection()!.removeAllRanges();
    doc.getSelection()!.addRange(range);

    clickInBook(doc, 0.9, paragraph);
    expect(fake.goRight).not.toHaveBeenCalled();

    doc.getSelection()!.removeAllRanges();
    clickInBook(doc, 0.9, paragraph);
    expect(fake.goRight).toHaveBeenCalledTimes(1);
  });

  it('ignores taps while a panel is open', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();
    pressInApp('t');

    clickInBook(doc, 0.9);
    clickInBook(doc, 0.5);

    expect(fake.goRight).not.toHaveBeenCalled();
    expect(chipsHidden()).toBe(false);
  });

  describe('taps on the stage around the column (the margins never reach the book iframe)', () => {
    const STAGE_WIDTH = 1440;

    function stageElement(): HTMLElement {
      const stage = screen.getByRole('region', { name: EPUB_LABELS.book });
      stage.getBoundingClientRect = () =>
        ({
          left: 0,
          right: STAGE_WIDTH,
          width: STAGE_WIDTH,
          top: 0,
          bottom: 900,
          height: 900,
        }) as DOMRect;
      return stage;
    }

    function clickStage(target: Element, clientX: number): void {
      fireEvent.click(target, { clientX });
    }

    it('left margin goes left, right margin goes right, the center toggles the HUD', async () => {
      await openReader(makeSession());
      const stage = stageElement();

      // The margins of a wide screen: the column sits between x=456 and x=984.
      clickStage(fake, 300);
      expect(fake.goLeft).toHaveBeenCalledTimes(1);
      clickStage(fake, 1300);
      expect(fake.goRight).toHaveBeenCalledTimes(1);
      clickStage(fake, 720);
      expect(chipsHidden()).toBe(true);
      clickStage(stage, 720);
      expect(chipsHidden()).toBe(false);

      expect(fake.goLeft).toHaveBeenCalledTimes(1);
      expect(fake.goRight).toHaveBeenCalledTimes(1);
    });

    it('maps the thirds of the stage, measured from its left edge', async () => {
      await openReader(makeSession());
      const stage = stageElement();
      stage.getBoundingClientRect = () =>
        ({ left: 100, right: 1100, width: 1000, top: 0, bottom: 900, height: 900 }) as DOMRect;

      clickStage(fake, 100 + 332);
      expect(fake.goLeft).toHaveBeenCalledTimes(1);
      clickStage(fake, 100 + 668);
      expect(fake.goRight).toHaveBeenCalledTimes(1);
      expect(chipsHidden()).toBe(false);
    });

    it('forward from the right margin at the end shows the end card', async () => {
      await openReader(makeSession());
      stageElement();
      fake.renderer.atEnd = true;

      clickStage(fake, 1300);

      expect(fake.goRight).not.toHaveBeenCalled();
      expect(
        screen.getByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') }),
      ).toBeInTheDocument();
    });

    it('a click on a HUD control does not turn the page', async () => {
      await openReader(makeSession());
      stageElement();

      fireEvent.click(screen.getByText('Caderno do Farol'), { clientX: 100 });
      fireEvent.click(screen.getByRole('button', { name: EPUB_LABELS.toc }), { clientX: 1300 });

      expect(fake.goLeft).not.toHaveBeenCalled();
      expect(fake.goRight).not.toHaveBeenCalled();
    });

    it('ignores a click whose target is neither the stage nor the view', async () => {
      await openReader(makeSession());
      stageElement();
      const inner = document.createElement('span');
      fake.append(inner);

      clickStage(inner, 1300);

      expect(fake.goRight).not.toHaveBeenCalled();
    });

    it('does nothing while a panel is open', async () => {
      await openReader(makeSession());
      stageElement();
      pressInApp('t');

      clickStage(fake, 1300);
      clickStage(fake, 300);
      clickStage(fake, 720);

      expect(fake.goLeft).not.toHaveBeenCalled();
      expect(fake.goRight).not.toHaveBeenCalled();
      expect(chipsHidden()).toBe(false);
    });

    it('does nothing while the external link dialog is open', async () => {
      vi.spyOn(window, 'open').mockImplementation(() => null);
      await openReader(makeSession());
      stageElement();
      act(() => {
        fake.dispatchEvent(
          new CustomEvent('external-link', {
            detail: { a: document.createElement('a'), href_: 'https://exemplo.org/' },
            cancelable: true,
          }),
        );
      });

      clickStage(fake, 1300);

      expect(fake.goRight).not.toHaveBeenCalled();
    });
  });

  it('stops listening to the book and the window after unmount', async () => {
    const closeSpy = vi.spyOn(ZipReader.prototype, 'close');
    const { unmount } = await openReader(makeSession());
    const doc = loadBookDocument();
    closeSpy.mockClear();

    unmount();

    expect(fake.close).toHaveBeenCalledTimes(1);
    expect(fake.isConnected).toBe(false);
    expect(closeSpy).toHaveBeenCalledTimes(1);
    pressInBook(doc, 'ArrowRight');
    clickInBook(doc, 0.9);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(fake.goRight).not.toHaveBeenCalled();
  });
});

describe('end of file', () => {
  it('forward at the last page shows the end card with the next file instead of navigating', async () => {
    const session = makeSession({ fileCount: 2 });
    await openReader(session);
    const doc = loadBookDocument();
    fake.renderer.atEnd = true;

    pressInBook(doc, 'ArrowRight');

    expect(fake.goRight).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') }),
    ).toBeInTheDocument();
  });

  it('shows the finished-work card on the last file', async () => {
    const base = makeSession({ fileCount: 2 });
    await openReader({ ...base, file: base.files[1]! }, { setup: () => undefined });
    const doc = loadBookDocument();
    fake.renderer.atEnd = true;

    pressInBook(doc, ' ');

    expect(fake.next).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: READER_LABELS.finishedWork })).toBeInTheDocument();
  });

  it('Space and a right tap at the end ask for the next file too', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();
    fake.renderer.atEnd = true;

    clickInBook(doc, 0.9);
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') }),
    ).toBeInTheDocument();
    expect(fake.goRight).not.toHaveBeenCalled();
  });

  it('going back dismisses the card without turning the page; going forward again shows it', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();
    fake.renderer.atEnd = true;
    pressInBook(doc, 'ArrowRight');

    pressInBook(doc, 'ArrowLeft');

    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') })).toBeNull();
    expect(fake.goLeft).not.toHaveBeenCalled();

    pressInBook(doc, 'ArrowRight');
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') }),
    ).toBeInTheDocument();
    pressInBook(doc, 'ArrowLeft');
    pressInBook(doc, 'ArrowLeft');
    expect(fake.goLeft).toHaveBeenCalledTimes(1);
  });

  it('does not show the card before the last page', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();
    fake.renderer.atEnd = false;

    pressInBook(doc, 'ArrowRight');

    expect(fake.goRight).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') })).toBeNull();
  });

  it('follows the page direction of the book: in a right-to-left book, left is forward', async () => {
    await openReader(makeSession(), {
      setup: (view) => {
        view.open.mockImplementation(async (book) => {
          (book as { dir?: string }).dir = 'rtl';
        });
      },
    });
    const doc = loadBookDocument();
    fake.renderer.atEnd = true;

    pressInBook(doc, 'ArrowRight');
    expect(fake.goRight).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') })).toBeNull();

    pressInBook(doc, 'ArrowLeft');
    expect(fake.goLeft).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') }),
    ).toBeInTheDocument();

    pressInBook(doc, 'ArrowRight');
    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') })).toBeNull();
    expect(fake.goRight).toHaveBeenCalledTimes(1);
  });

  it('closes the card when a relocate says the reader is not at the end any more', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();
    fake.renderer.atEnd = true;
    pressInBook(doc, 'ArrowRight');

    fake.renderer.atEnd = false;
    relocate({ cfi: CFI, fraction: 0.5, section: { current: 0, total: 1 } });

    expect(screen.queryByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') })).toBeNull();
  });

  it('fixed layout: the last linear section is the end', async () => {
    fake = makeFakeView({ fixed: true });
    await openReader(makeSession(), { blob: fixture('fixed-layout.epub') });
    const doc = loadBookDocument();

    relocate({ cfi: CFI, fraction: 0.5, section: { current: 1, total: 3 } });
    pressInBook(doc, 'ArrowRight');
    expect(fake.goRight).toHaveBeenCalledTimes(1);

    relocate({ cfi: `${CFI}2`, fraction: 1, section: { current: 2, total: 3 } });
    pressInBook(doc, 'ArrowRight');
    expect(fake.goRight).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') }),
    ).toBeInTheDocument();
  });

  it('Esc closes the topmost thing first: panel, then end card, then leaves for the work', async () => {
    const session = makeSession();
    await openReader(session);
    const doc = loadBookDocument();
    fake.renderer.atEnd = true;
    pressInBook(doc, 'ArrowRight');
    pressInApp('t');
    expect(screen.getByRole('navigation', { name: EPUB_LABELS.toc })).toBeInTheDocument();
    const cardHeading = { name: READER_LABELS.nextUp('Vol. 2') };

    pressInApp('Escape');
    expect(screen.queryByRole('navigation', { name: EPUB_LABELS.toc })).toBeNull();
    expect(screen.getByRole('heading', cardHeading)).toBeInTheDocument();
    expect(pathOf()).toBe('/ler/atual');

    pressInBook(doc, 'Escape');
    expect(screen.queryByRole('heading', cardHeading)).toBeNull();
    expect(pathOf()).toBe('/ler/atual');

    pressInBook(doc, 'Escape');
    expect(pathOf()).toBe(workPath(session.work.id));
  });
});

describe('progress', () => {
  it('saves the first relocate at once: opening counts as reading', async () => {
    const session = makeSession();
    await openReader(session);

    relocate({ cfi: CFI, fraction: 0.2, section: { current: 0, total: 2 } });

    expect(recordSpy).toHaveBeenCalledTimes(1);
    expect(recordSpy).toHaveBeenCalledWith({
      workFileId: session.file.id,
      locator: { type: 'epub', cfi: CFI, fraction: 0.2 },
      fraction: 0.2,
      reachedEnd: false,
    });
  });

  it('opening never moves the saved position: not to the start of the section, nor to a page of a layout that is not final', async () => {
    let whileOpening = -1;
    await openReader(makeSession({ locator: { type: 'epub', cfi: CFI, fraction: 0.5 } }), {
      setup: (view) =>
        view.init.mockImplementation(async () => {
          relocate({ cfi: 'epubcfi(/6/4!/4)', fraction: 0, section: { current: 1, total: 2 } });
          await Promise.resolve();
          whileOpening = recordSpy.mock.calls.length;
          relocate({ cfi: `${CFI}2`, fraction: 0.1, section: { current: 1, total: 2 } });
        }),
    });

    expect(whileOpening).toBe(0);
    expect(recordSpy).toHaveBeenCalledTimes(1);
    expect(recordSpy).toHaveBeenCalledWith(
      expect.objectContaining({ locator: { type: 'epub', cfi: CFI, fraction: 0.5 } }),
    );
  });

  it('a new book saves where the opening ended', async () => {
    await openReader(makeSession(), {
      setup: (view) =>
        view.init.mockImplementation(async () => {
          relocate({ cfi: CFI, fraction: 0.1, section: { current: 0, total: 2 } });
        }),
    });

    expect(recordSpy).toHaveBeenCalledTimes(1);
    expect(recordSpy).toHaveBeenCalledWith(
      expect.objectContaining({ locator: { type: 'epub', cfi: CFI, fraction: 0.1 } }),
    );
  });

  it('saves nothing when the reader is left before the saved position opened', async () => {
    const session = makeSession({ locator: { type: 'epub', cfi: CFI, fraction: 0.5 } });
    await store.put(session.file.storageKey, importFixture('book.epub'));
    fake.init.mockImplementation(() => {
      relocate({ cfi: 'epubcfi(/6/4!/4)', fraction: 0, section: { current: 1, total: 2 } });
      return new Promise(() => {});
    });
    const { unmount } = render(<Harness session={session} />);
    await waitFor(() => expect(fake.init).toHaveBeenCalled());

    unmount();

    expect(recordSpy).not.toHaveBeenCalled();
  });

  it('never saves a position reported before the pages are laid out (NaN)', async () => {
    await openReader(makeSession());

    relocate({ cfi: 'epubcfi(/6/2!/4)', fraction: Number.NaN, section: { current: 0, total: 2 } });
    expect(recordSpy).not.toHaveBeenCalled();
    relocate({ cfi: CFI, fraction: 0.4, section: { current: 0, total: 2 } });

    expect(recordSpy).toHaveBeenCalledTimes(1);
    expect(recordSpy).toHaveBeenCalledWith(expect.objectContaining({ fraction: 0.4 }));
  });

  it('clamps the fraction and takes reachedEnd from the paginator, not from the fraction', async () => {
    await openReader(makeSession());
    fake.renderer.atEnd = false;

    relocate({ cfi: CFI, fraction: 1.3, section: { current: 0, total: 2 } });

    expect(recordSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        locator: { type: 'epub', cfi: CFI, fraction: 1 },
        reachedEnd: false,
      }),
    );
  });

  it('reachedEnd is true on the last page of the last section', async () => {
    await openReader(makeSession());
    fake.renderer.atEnd = true;

    relocate({ cfi: CFI, fraction: 1.1, section: { current: 1, total: 2 } });

    expect(recordSpy).toHaveBeenLastCalledWith(expect.objectContaining({ reachedEnd: true }));
  });

  it('never saves an empty cfi', async () => {
    await openReader(makeSession());

    relocate({ cfi: '', fraction: 0.2, section: { current: 0, total: 2 } });
    relocate({ fraction: 0.2, section: { current: 0, total: 2 } });

    expect(recordSpy).not.toHaveBeenCalled();
  });

  it('fixed layout: reachedEnd only on the last linear section', async () => {
    fake = makeFakeView({ fixed: true });
    await openReader(makeSession(), { blob: fixture('fixed-layout.epub') });

    relocate({ cfi: CFI, fraction: 0.99, section: { current: 1, total: 3 } });
    expect(recordSpy).toHaveBeenLastCalledWith(expect.objectContaining({ reachedEnd: false }));
    expect(fake.atEndRead).not.toHaveBeenCalled();
  });

  it('flushes a pending position on unmount, under the file that was open', async () => {
    const session = makeSession();
    const { unmount } = await openReader(session);
    relocate({ cfi: CFI, fraction: 0.1, section: { current: 0, total: 2 } });
    recordSpy.mockClear();
    relocate({ cfi: `${CFI}9`, fraction: 0.6, section: { current: 1, total: 2 } });
    expect(recordSpy).not.toHaveBeenCalled();

    unmount();

    expect(recordSpy).toHaveBeenCalledTimes(1);
    expect(recordSpy).toHaveBeenCalledWith({
      workFileId: session.file.id,
      locator: { type: 'epub', cfi: `${CFI}9`, fraction: 0.6 },
      fraction: 0.6,
      reachedEnd: false,
    });
  });

  it('refuses files dropped on the book iframe, leaves dragged text alone, and cleans up on unmount', async () => {
    const { unmount } = await openReader(makeSession());
    const doc = loadBookDocument();

    function dispatchDrag(type: 'dragover' | 'drop', types: string[]) {
      const dataTransfer = { types, files: [], dropEffect: 'move' };
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
      doc.body.dispatchEvent(event);
      return { event, dataTransfer };
    }

    const overFile = dispatchDrag('dragover', ['Files']);
    expect(overFile.event.defaultPrevented).toBe(true);
    expect(overFile.dataTransfer.dropEffect).toBe('none');
    expect(dispatchDrag('drop', ['Files']).event.defaultPrevented).toBe(true);

    const overText = dispatchDrag('dragover', ['text/plain']);
    expect(overText.event.defaultPrevented).toBe(false);
    expect(overText.dataTransfer.dropEffect).toBe('move');
    expect(dispatchDrag('drop', ['text/plain']).event.defaultPrevented).toBe(false);

    unmount();
    expect(dispatchDrag('dragover', ['Files']).event.defaultPrevented).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// Only the person moves the saved position: the renderer says why the book moved (spec 19).
// ---------------------------------------------------------------------------------------------

const at = (n: number, fraction: number, section = 0, tocItem?: unknown) => ({
  cfi: `epubcfi(/6/4!/4/${n})`,
  fraction,
  section: { current: section, total: 2 },
  tocItem,
});

/** The last pages of the book: the second section of the two of the fixture. */
const lastPage = (n: number) => at(n, 0.95, 1);

const savedCalls = () =>
  recordSpy.mock.calls.map(
    ([input]) => input as { locator: { cfi: string } | null; reachedEnd: boolean },
  );

/** Leaving flushes whatever waits for the debounce. */
function leaveAndListSaves(unmount: () => void) {
  unmount();
  return savedCalls().map(({ locator, reachedEnd }) => [locator?.cfi, reachedEnd]);
}

const endCard = () => screen.queryByRole('heading', { name: READER_LABELS.nextUp('Vol. 2') });

describe('corrections of the layout are not reading', () => {
  it('saves nothing for an anchor relocation, and updates what the controls show', async () => {
    const { unmount } = await openReader(makeSession());
    relocate(at(1, 0.2));

    relocate(at(2, 0.6), 'anchor');

    // The bar mounts only once the app settings are read, which opening does not wait for.
    expect(
      await screen.findByRole('slider', { name: READER_CONTROLS_LABELS.bookBar }),
    ).toHaveAttribute('aria-valuenow', '60');
    expect(leaveAndListSaves(unmount)).toEqual([[at(1, 0.2).cfi, false]]);
  });

  it('does not touch a turn that waits to be saved', async () => {
    const { unmount } = await openReader(makeSession());
    relocate(at(1, 0.2));
    relocate(at(2, 0.3));
    fake.renderer.atEnd = true;

    relocate(at(3, 0.95, 1), 'anchor');

    expect(leaveAndListSaves(unmount)).toEqual([
      [at(1, 0.2).cfi, false],
      [at(2, 0.3).cfi, false],
    ]);
  });

  it('a tap after a correction on the last page neither saves nor marks as read', async () => {
    const { unmount } = await openReader(makeSession());
    const doc = loadBookDocument();
    relocate(at(1, 0.2));
    fake.renderer.atEnd = true;
    relocate(lastPage(7), 'anchor');

    // The paginator snaps back to the page it is on after any touch.
    clickInBook(doc, 0.5);
    relocate(lastPage(7), 'snap');

    expect(leaveAndListSaves(unmount)).toEqual([[at(1, 0.2).cfi, false]]);
  });

  it('a swipe to another page is reading', async () => {
    const { unmount } = await openReader(makeSession());
    relocate(at(1, 0.2));
    relocate(at(2, 0.3), 'anchor');

    relocate(at(3, 0.4), 'snap');

    expect(leaveAndListSaves(unmount)).toEqual([
      [at(1, 0.2).cfi, false],
      [at(3, 0.4).cfi, false],
    ]);
  });

  it.each([
    ['the key', (doc: Document) => pressInBook(doc, 'ArrowRight')],
    ['a tap', (doc: Document) => clickInBook(doc, 0.9)],
  ])(
    'asking to go past an end brought on screen by a correction reads it: %s',
    async (_name, ask) => {
      await openReader(makeSession());
      const doc = loadBookDocument();
      relocate(at(1, 0.2));
      fake.renderer.atEnd = true;
      relocate(lastPage(7), 'anchor');
      recordSpy.mockClear();

      ask(doc);

      expect(endCard()).toBeInTheDocument();
      expect(savedCalls()).toEqual([
        expect.objectContaining({ locator: expect.anything(), reachedEnd: true }),
      ]);
    },
  );

  it('reachedEnd is what the page was at the turn, whatever the layout does before the write', async () => {
    const { unmount } = await openReader(makeSession());
    relocate(at(1, 0.2));
    relocate(at(2, 0.9, 1));

    fake.renderer.atEnd = true;
    relocate(at(2, 0.9, 1), 'anchor');

    expect(leaveAndListSaves(unmount)).toEqual([
      [at(1, 0.2).cfi, false],
      [at(2, 0.9).cfi, false],
    ]);
  });

  it('opening a saved position that now is the last page does not mark the book as read', async () => {
    const session = makeSession({ locator: { type: 'epub', cfi: CFI, fraction: 0.9 } });
    await openReader(session, {
      setup: (view) =>
        view.init.mockImplementation(async () => {
          view.renderer.atEnd = true;
          relocate(lastPage(7), 'navigation');
        }),
    });

    expect(savedCalls()).toEqual([
      expect.objectContaining({
        locator: { type: 'epub', cfi: CFI, fraction: 0.9 },
        reachedEnd: false,
      }),
    ]);
  });
});

describe('the same passage after a jump', () => {
  const range = { startContainer: document.body };
  const frames = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 80)));

  it('gives the paginator the visible range after a jump, and saves nothing for that', async () => {
    const { unmount } = await openReader(makeSession());
    relocate(at(1, 0.2));
    fake.renderer.scrollToAnchor.mockImplementation(async () => {
      relocate({ ...at(9, 0.5), range }, 'navigation');
    });

    relocate({ ...at(2, 0.5), range }, 'navigation');
    await frames();

    expect(fake.renderer.scrollToAnchor).toHaveBeenCalledTimes(1);
    expect(fake.renderer.scrollToAnchor).toHaveBeenCalledWith(range);
    expect(leaveAndListSaves(unmount)).toEqual([
      [at(1, 0.2).cfi, false],
      [at(2, 0.5).cfi, false],
    ]);
  });

  it('does not move a book the person turned meanwhile', async () => {
    await openReader(makeSession());
    relocate(at(1, 0.2));

    relocate({ ...at(2, 0.5), range }, 'navigation');
    relocate({ ...at(3, 0.6), range }, 'page');
    await frames();

    expect(fake.renderer.scrollToAnchor).not.toHaveBeenCalled();
  });
});

describe('where a jump settles', () => {
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document, 'visibilityState');
  });

  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  /**
   * A jump into a section whose font is still loading: it first shows `from`. `arrive` brings the
   * font, the paginator lays out again (a correction) and the place on screen becomes `to`.
   */
  async function jumpWithLateFont(
    opts: { from?: ReturnType<typeof at>; session?: ReaderSession } = {},
  ) {
    let load!: () => void;
    const ready = new Promise<void>((resolve) => {
      load = resolve;
    });
    const range = { startContainer: { ownerDocument: { fonts: { ready } } } };
    let size = { width: 800, height: 600 };
    fake.getBoundingClientRect = () => size as DOMRect;
    const session = opts.session ?? makeSession();
    const utils = await openReader(session);
    relocate(at(1, 0.2));
    recordSpy.mockClear();
    vi.useFakeTimers();
    relocate({ ...(opts.from ?? at(2, 0.5)), range }, 'navigation');

    return {
      ...utils,
      session,
      resize: (width: number) => {
        size = { ...size, width };
      },
      arrive: async (to: Record<string, unknown> = at(3, 0.55)) => {
        relocate({ ...to, range }, 'anchor');
        load();
        await pass(100);
      },
    };
  }

  const written = () => savedCalls().map(({ locator, reachedEnd }) => [locator?.cfi, reachedEnd]);

  it('saves the place on screen once the font has arrived, not the one it passed through', async () => {
    const jump = await jumpWithLateFont();
    await pass(3 * EPUB_PROGRESS_DEBOUNCE_MS);
    expect(written()).toEqual([]);

    await jump.arrive();
    await pass(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(written()).toEqual([[at(3, 0.55).cfi, false]]);
  });

  it('keeps the first report when the stage changed its size in between', async () => {
    const jump = await jumpWithLateFont();

    jump.resize(500);
    await jump.arrive();
    await pass(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(written()).toEqual([[at(2, 0.5).cfi, false]]);
  });

  it('keeps the first report when a text setting changed in between', async () => {
    const jump = await jumpWithLateFont();

    const settings = makeSettings(jump.session.work.id, { fontSize: 150 });
    jump.rerenderWith({ ...jump.session, readerSettings: settings });
    await jump.arrive();
    await pass(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(written()).toEqual([[at(2, 0.5).cfi, false]]);
  });

  it('keeps the first report when the settled place is not laid out (NaN)', async () => {
    const jump = await jumpWithLateFont();

    await jump.arrive(at(3, Number.NaN));
    await pass(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(written()).toEqual([[at(2, 0.5).cfi, false]]);
  });

  it('writes the first report when the page is hidden before settling, then the settled one', async () => {
    const jump = await jumpWithLateFont();

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    fireEvent(document, new Event('visibilitychange'));
    expect(written()).toEqual([[at(2, 0.5).cfi, false]]);

    await jump.arrive();
    await pass(EPUB_PROGRESS_DEBOUNCE_MS);
    expect(written()).toEqual([
      [at(2, 0.5).cfi, false],
      [at(3, 0.55).cfi, false],
    ]);
  });

  it('writes the first report when the reader is left before settling', async () => {
    const jump = await jumpWithLateFont();

    expect(leaveAndListSaves(jump.unmount)).toEqual([[at(2, 0.5).cfi, false]]);
  });

  it.each([
    ['the same place', at(2, 0.95, 1)],
    ['another place', at(3, 0.9, 1)],
  ])(
    'a jump that looked like the last page and settles before it does not mark as read: %s',
    async (_name, to) => {
      fake.renderer.atEnd = true;
      const jump = await jumpWithLateFont({ from: at(2, 0.95, 1) });
      await pass(3 * EPUB_PROGRESS_DEBOUNCE_MS);
      expect(written()).toEqual([]);

      fake.renderer.atEnd = false;
      await jump.arrive(to);
      await pass(EPUB_PROGRESS_DEBOUNCE_MS);

      expect(written()).toEqual([[to.cfi, false]]);
    },
  );

  it.each([
    ['the same place', at(2, 0.95, 1)],
    ['another place', at(3, 0.97, 1)],
  ])('a jump that settles on the last page marks it as read: %s', async (_name, to) => {
    const jump = await jumpWithLateFont({ from: at(2, 0.95, 1) });

    fake.renderer.atEnd = true;
    await jump.arrive(to);
    await pass(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(written()).toEqual([[to.cfi, true]]);
  });

  it('saves nothing of a jump the person turned away from', async () => {
    const jump = await jumpWithLateFont();

    relocate(at(4, 0.6), 'page');
    await jump.arrive();
    await pass(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(written()).toEqual([[at(4, 0.6).cfi, false]]);
  });

  it('still writes the first report when the next move goes nowhere', async () => {
    const jump = await jumpWithLateFont();

    // The turn answers, and the book does not move.
    pressInApp('ArrowLeft');
    await jump.arrive();
    await pass(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(fake.goLeft).toHaveBeenCalled();
    expect(written()).toEqual([[at(2, 0.5).cfi, false]]);
  });
});

describe('the entries of the contents', () => {
  const stepper = (name: string) => screen.getByRole('button', { name });
  const next = () => stepper(READER_CONTROLS_LABELS.nextEntry);
  const previous = () => stepper(READER_CONTROLS_LABELS.previousEntry);

  /** Two entries in each section, the second of the first one with the same page as the first. */
  async function openWithEntries() {
    const toc = [
      { label: 'Um', href: 'EPUB/a.xhtml' },
      { label: 'Dois', href: 'EPUB/a.xhtml' },
      { label: 'Três', href: 'EPUB/b.xhtml' },
      { label: 'Sem destino', href: null },
    ];
    const utils = await openReader(makeSession(), {
      // A book of two sections.
      blob: fixture('no-toc.epub'),
      setup: (view) =>
        view.open.mockImplementation(async (book) => {
          Object.assign(book as object, {
            toc,
            resolveHref: (href: string) => ({ index: href.endsWith('a.xhtml') ? 0 : 1 }),
          });
        }),
    });
    return { ...utils, toc };
  }

  const current = (position: number, title: string) =>
    screen.queryByRole('button', {
      name: READER_CONTROLS_LABELS.openContents({ position, title }, 3),
    });

  it('two quick presses of › move two entries, also when both are on the same page', async () => {
    const { toc } = await openWithEntries();
    relocate(at(1, 0.1, 0, toc[0]));
    expect(previous()).toBeDisabled();

    fireEvent.click(next());
    fireEvent.click(next());

    expect(current(3, 'Três')).toBeInTheDocument();
    expect(next()).toBeDisabled();
    await waitFor(() => expect(fake.goTo).toHaveBeenLastCalledWith('EPUB/b.xhtml'));
  });

  it('keeps the entry asked for through what the engine says and through corrections', async () => {
    const { toc } = await openWithEntries();
    relocate(at(1, 0.1, 0, toc[0]));
    fake.goTo.mockImplementation(async () => {
      relocate(at(1, 0.1, 0, toc[0]), 'navigation');
      return { index: 0 };
    });

    await act(async () => {
      fireEvent.click(next());
    });
    relocate(at(1, 0.1, 0, toc[0]), 'anchor');
    relocate(at(1, 0.1, 0, toc[0]), 'snap');

    expect(current(2, 'Dois')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(previous());
    });
    expect(current(1, 'Um')).toBeInTheDocument();
  });

  it('keeps the entry asked for when the jump settles', async () => {
    const { toc } = await openWithEntries();
    relocate(at(1, 0.1, 0, toc[0]));
    const range = { startContainer: document.body };
    fake.goTo.mockImplementation(async () => {
      relocate({ ...at(1, 0.1, 0, toc[0]), range }, 'navigation');
      return { index: 0 };
    });

    await act(async () => {
      fireEvent.click(next());
      await new Promise((resolve) => setTimeout(resolve, 80));
    });

    expect(fake.renderer.scrollToAnchor).toHaveBeenCalledWith(range);
    expect(current(2, 'Dois')).toBeInTheDocument();
  });

  it('a turn of the person gives the current entry back to the engine', async () => {
    const { toc } = await openWithEntries();
    relocate(at(1, 0.1, 0, toc[0]));
    await act(async () => {
      fireEvent.click(next());
    });

    relocate(at(2, 0.2, 0, toc[0]));

    expect(current(1, 'Um')).toBeInTheDocument();
  });

  it('goes back to the real entry when the jump fails', async () => {
    const { toc } = await openWithEntries();
    relocate(at(1, 0.1, 0, toc[0]));
    fake.goTo.mockResolvedValue(undefined);

    await act(async () => {
      fireEvent.click(next());
    });

    expect(current(1, 'Um')).toBeInTheDocument();
  });

  it('before the first entry only the total shows, and › goes to the first', async () => {
    await openWithEntries();
    relocate(at(1, 0.01, 0, undefined));

    expect(
      screen.getByRole('button', { name: READER_CONTROLS_LABELS.openContents(null, 3) }),
    ).toHaveTextContent('/ 3');
    expect(previous()).toBeDisabled();
    await act(async () => {
      fireEvent.click(next());
    });
    expect(current(1, 'Um')).toBeInTheDocument();
  });

  it('numbers only the first entry of each section, and disables one that leads nowhere', async () => {
    await openWithEntries();
    relocate(at(1, 0.1));
    pressInApp('t');
    const rows = within(screen.getByRole('navigation', { name: EPUB_LABELS.toc })).getAllByRole(
      'button',
    );

    expect(rows.map((row) => row.textContent?.match(/\d+%/)?.[0] ?? null)).toEqual([
      '0%',
      null,
      '50%',
      null,
    ]);
    expect(rows[3]).toBeDisabled();
  });
});

describe('the progress bar', () => {
  const slider = () => screen.getByRole('slider', { name: READER_CONTROLS_LABELS.bookBar });

  async function openAt(fraction: number) {
    const utils = await openReader(makeSession());
    relocate(at(1, fraction));
    await waitFor(() => expect(slider()).toBeInTheDocument());
    return utils;
  }

  it('a key that leaves the book on the same page turns one page', async () => {
    await openAt(0.4);

    await act(async () => {
      fireEvent.keyDown(slider(), { key: 'ArrowRight' });
    });
    expect(fake.goToFraction).toHaveBeenCalledWith(0.41);
    expect(fake.next).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.keyDown(slider(), { key: 'ArrowLeft' });
    });
    expect(fake.prev).toHaveBeenCalledTimes(1);
  });

  it('turns nothing when the jump itself moved', async () => {
    await openAt(0.4);
    fake.goToFraction.mockImplementation(async () => relocate(at(2, 0.41), 'navigation'));

    await act(async () => {
      fireEvent.keyDown(slider(), { key: 'ArrowRight' });
    });

    expect(fake.next).not.toHaveBeenCalled();
  });

  it('a key that lands the other way comes back and turns one page', async () => {
    await openAt(0.4);
    // Asked back to 39%, the nearest page is one ahead.
    fake.goToFraction.mockImplementation(async () => relocate(at(2, 0.45), 'navigation'));

    await act(async () => {
      fireEvent.keyDown(slider(), { key: 'ArrowLeft' });
    });

    expect(fake.goTo).toHaveBeenCalledWith(at(1, 0.4).cfi);
    expect(fake.prev).toHaveBeenCalledTimes(1);
    expect(fake.next).not.toHaveBeenCalled();
  });

  it('a key reaches the end when the bar already rounds to 100%', async () => {
    await openAt(0.996);
    fake.renderer.goTo.mockImplementation(async () => relocate(at(2, 1), 'navigation'));

    await act(async () => {
      fireEvent.keyDown(slider(), { key: 'ArrowRight' });
    });

    expect(fake.renderer.goTo).toHaveBeenCalledTimes(1);
    expect(fake.goTo).not.toHaveBeenCalled();
    expect(fake.prev).not.toHaveBeenCalled();
  });

  it('a click does what it says, with no page turned after it', async () => {
    await openAt(0.4);
    slider().getBoundingClientRect = () =>
      ({ left: 0, right: 1000, width: 1000, top: 0, bottom: 24, height: 24 }) as DOMRect;

    await act(async () => {
      for (const type of ['pointerDown', 'pointerUp'] as const) {
        fireEvent[type](slider(), { clientX: 400, button: 0, isPrimary: true, pointerId: 1 });
      }
    });

    expect(fake.next).not.toHaveBeenCalled();
    expect(fake.prev).not.toHaveBeenCalled();
  });

  it('goes to the edges of the book at 0 and 100%', async () => {
    await openAt(0.4);

    await act(async () => {
      fireEvent.keyDown(slider(), { key: 'Home' });
    });
    expect(fake.renderer.firstSection).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.keyDown(slider(), { key: 'End' });
    });
    expect(fake.renderer.goTo).toHaveBeenCalledTimes(1);
    expect(fake.goToFraction).not.toHaveBeenCalled();
  });

  it('closes the end card on a jump', async () => {
    await openAt(0.4);
    fake.renderer.atEnd = true;
    pressInApp(' ');
    expect(endCard()).toBeInTheDocument();

    await act(async () => {
      fireEvent.keyDown(slider(), { key: 'ArrowLeft' });
    });

    expect(endCard()).not.toBeInTheDocument();
  });

  it('sits where the text setting of the work says, not where the images one does', async () => {
    const session = makeSession();
    const settings = makeSettings(session.work.id, { progressBar: 'left' });
    settings.visual.progressBar = 'top';
    await openReader({ ...session, readerSettings: settings });

    relocate(at(1, 0.4));

    await waitFor(() => expect(slider()).toHaveAttribute('aria-orientation', 'vertical'));
  });

  it('follows only the app setting in a fixed layout', async () => {
    fake = makeFakeView({ fixed: true });
    const session = makeSession();
    await openReader(
      { ...session, readerSettings: makeSettings(session.work.id, { progressBar: 'left' }) },
      { blob: fixture('fixed-layout.epub') },
    );

    relocate(at(1, 0.4));

    await waitFor(() => expect(slider()).toHaveAttribute('aria-orientation', 'horizontal'));
  });

  it('is not there for a book with no progress to show', async () => {
    await openReader(makeSession());

    relocate({ cfi: CFI, fraction: Number.NaN, section: { current: 0, total: 2 } });

    expect(
      screen.queryByRole('slider', { name: READER_CONTROLS_LABELS.bookBar }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });
});

describe('keys of the panels', () => {
  it('a held key does not switch a panel, the controls or anything else on and off', async () => {
    await openReader(makeSession());

    for (const key of ['t', 'x', '?', 's', 'c']) {
      fireEvent.keyDown(document.body, { key, repeat: true });
    }

    expect(chipsHidden()).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('with a panel open only Esc and its own key act, also from the book frame', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();
    pressInApp('t');

    expect(pressInBook(doc, ' ').defaultPrevented).toBe(true);
    pressInApp('s');
    pressInApp('ArrowRight');

    expect(fake.next).not.toHaveBeenCalled();
    expect(fake.goRight).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.appearance })).not.toBeInTheDocument();
    pressInBook(doc, 't');
    expect(screen.queryByRole('navigation', { name: EPUB_LABELS.toc })).not.toBeInTheDocument();
  });

  it('C does nothing in a work of one file, which has no Arquivos', async () => {
    await openReader(makeSession({ fileCount: 1 }));

    pressInApp('c');

    expect(
      screen.queryByRole('button', { name: READER_CONTROLS_LABELS.files }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('in full screen Esc only leaves it, also from the book frame', async () => {
    await openReader(makeSession());
    const doc = loadBookDocument();
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.documentElement,
    });
    try {
      pressInBook(doc, 'Escape');
      pressInApp('Escape');
      expect(pathOf()).toBe('/ler/atual');
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement');
    }
  });

  it('with the drawer of the desktop open a tap on the page still turns it', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.startsWith('(min-width'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    await openReader(makeSession());
    const doc = loadBookDocument();
    pressInApp('t');

    clickInBook(doc, 0.9);

    expect(fake.goRight).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('navigation', { name: EPUB_LABELS.toc })).toBeInTheDocument();
  });
});

describe('the controls over a light page', () => {
  const themeOfControls = () =>
    screen.getByTestId('reader-controls').closest('[data-theme]')?.getAttribute('data-theme');

  it.each([
    ['light', 'paper', 'matte'],
    ['light', 'sepia', 'matte'],
    ['light', 'dark', undefined],
    ['matte', 'paper', undefined],
  ] as const)('app %s, page %s: %s', async (app, page, expected) => {
    await initAppSettings();
    await appSettingsRepo.update({ theme: app });
    await openReader(makeSession({ text: { theme: page } }));

    await waitFor(() => expect(themeOfControls()).toBe(expected));
  });
});

describe('the debounce', () => {
  it('writes a turn about a second later', async () => {
    await openReader(makeSession());
    relocate(at(1, 0.2));
    recordSpy.mockClear();
    vi.useFakeTimers();
    try {
      relocate(at(2, 0.3));
      expect(recordSpy).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(EPUB_PROGRESS_DEBOUNCE_MS);
      });
      expect(recordSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

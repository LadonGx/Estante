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
  READER_ERROR_LABELS,
  READER_LABELS,
} from '../../../constants/labels';
import { setFileStore } from '../../../data/file-store';
import { MemoryFileStore } from '../../../data/file-store/memory-file-store';
import { progressRepo, type ReaderSession } from '../../../data/repos';
import type { View } from '../../../vendor/foliate-js/view.js';
import { EpubReader } from './epub-reader';
import { createBookView } from './open-book';
import { columnWidthPx } from './text-styles';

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
  const renderer = {
    setStyles: vi.fn(),
    setAttribute: vi.fn(),
    firstSection: vi.fn(async () => undefined),
    lastSection: vi.fn(async () => undefined),
    goTo: vi.fn<(target: { index: number; anchor?: unknown }) => Promise<void>>(
      async () => undefined,
    ),
    get atEnd(): boolean {
      atEndRead();
      return atEnd;
    },
    set atEnd(value: boolean) {
      atEnd = value;
    },
  };
  const element = document.createElement('div');
  const fake = Object.assign(element, {
    renderer,
    isFixedLayout: opts.fixed ?? false,
    atEndRead,
    open: vi.fn<(book: unknown) => Promise<void>>(async () => undefined),
    init: vi.fn<(options: { lastLocation?: string }) => Promise<void>>(async () => undefined),
    close: vi.fn(),
    goTo: vi.fn<(target: string | number) => Promise<void>>(async () => undefined),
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
  await screen.findByTestId('epub-hud-chips');
  return {
    ...utils,
    rerenderWith: (next: ReaderSession) => utils.rerender(<Harness session={next} />),
  };
}

function chipsHidden(): boolean {
  return screen.getByTestId('epub-hud-chips').getAttribute('aria-hidden') === 'true';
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

function relocate(detail: Record<string, unknown>): void {
  act(() => {
    fake.dispatchEvent(new CustomEvent('relocate', { detail }));
  });
}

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
    expect(screen.getByTestId('epub-hud-chips')).toBeInTheDocument();
  });

  it('opens at the start, with no error, when resolving the saved CFI throws', async () => {
    fake.resolveNavigation.mockImplementation(() => {
      throw new Error('bad cfi');
    });

    await openReader(makeSession({ locator: { type: 'epub', cfi: CFI, fraction: 0.4 } }));

    expect(fake.init).toHaveBeenCalledTimes(1);
    expect(fake.init).toHaveBeenCalledWith({});
    expect(screen.queryByText(READER_ERROR_LABELS.corruptTitle)).not.toBeInTheDocument();
    expect(screen.getByTestId('epub-hud-chips')).toBeInTheDocument();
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
    expect(screen.getByTestId('epub-hud-chips')).toBeInTheDocument();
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
    fireEvent.click(within(drawer).getByRole('button', { name: first!.label }));

    expect(fake.goTo).toHaveBeenCalledWith(first!.href);
    expect(screen.queryByRole('navigation', { name: EPUB_LABELS.toc })).not.toBeInTheDocument();
  });

  it('shows the empty message for a book without a TOC', async () => {
    await openReader(makeSession(), { blob: fixture('no-toc.epub') });

    pressInApp('t');

    expect(screen.getByText(EPUB_LABELS.emptyToc)).toBeInTheDocument();
  });

  it('highlights the current chapter and shows the progress chip from the relocate event', async () => {
    await openReader(makeSession());
    const [first] = bookOpenedByTheView().toc ?? [];

    relocate({
      cfi: CFI,
      fraction: 0.42,
      section: { current: 0, total: 2 },
      tocItem: { label: first!.label, href: first!.href },
    });
    // (The chip splits the chapter and the percentage into spans: match the text of the layer.)
    expect(screen.getByTestId('epub-hud-chips')).toHaveTextContent(
      EPUB_LABELS.progressChip(first!.label, 42),
    );

    pressInApp('t');
    expect(
      within(screen.getByRole('navigation', { name: EPUB_LABELS.toc })).getByRole('button', {
        name: first!.label,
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
    expect(screen.getByTestId('epub-hud-chips')).toBeInTheDocument();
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
    await openReader(makeSession(), { blob: fixture('fixed-layout.epub') });
    const doc = loadBookDocument();

    pressInBook(doc, 'End');

    expect(fake.renderer.goTo).not.toHaveBeenCalled();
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

      fireEvent.click(screen.getByRole('button', { name: EPUB_LABELS.toc }), { clientX: 1300 });
      fireEvent.click(screen.getByText('Caderno do Farol'), { clientX: 100 });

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

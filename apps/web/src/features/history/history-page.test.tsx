import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouterProvider, createMemoryRouter } from 'react-router';
import {
  toSortTitle,
  type FileFormat,
  type Locator,
  type Progress,
  type Work,
  type WorkFile,
  type WorkKind,
  defaultWorkFields,
} from '@estante/shared';
import { readerPath, ROUTES, workPath } from '../../app/routes';
import { mockViewport, renderApp } from '../../app/test-utils';
import { SHEET_QUERY } from '../../app/use-media-query';
import { initAppSettings } from '../../data/app-settings-init';
import { db, resetDbForTests } from '../../data/db';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import {
  ACTIVITY_LIMIT,
  progressRepo,
  useHistorySnapshot,
  workFileRepo,
  workRepo,
  type HistorySnapshot,
} from '../../data/repos';
import { workFileInput, workInput } from '../../data/repos/test-fixtures';
import { ToastProvider } from '../../ui';
import { HistoryPage } from './history-page';

const realHooks = vi.hoisted(() => ({
  useHistorySnapshot: null as null | (() => import('../../data/repos').HistorySnapshot | undefined),
}));

vi.mock('../../data/repos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../data/repos')>();
  realHooks.useHistorySnapshot = actual.useHistorySnapshot;
  return {
    ...actual,
    useHistorySnapshot: vi.fn(actual.useHistorySnapshot),
  };
});

/** Local time, so the tests never depend on the machine's time zone. */
const NOW = new Date(2026, 2, 10, 15, 0, 0);

let hashCounter = 1;

function nextHash(): string {
  const hex = hashCounter.toString(16).padStart(64, '0');
  hashCounter += 1;
  return hex;
}

interface SeedFileSpec {
  label: string;
  format?: FileFormat;
}

interface SeededWork {
  work: Work;
  files: WorkFile[];
}

async function seedWork(
  title: string,
  kind: WorkKind,
  fileSpecs: SeedFileSpec[],
  options: { authors?: string[] } = {},
): Promise<SeededWork> {
  const defaultFormat: FileFormat = kind === 'book' ? 'epub' : kind === 'document' ? 'pdf' : 'cbz';
  const work = await workRepo.create(
    workInput({
      title,
      sortTitle: toSortTitle(title),
      kind,
      authors: options.authors ?? [],
      coverKey: null,
    }),
  );

  const files: WorkFile[] = [];
  for (let i = 0; i < fileSpecs.length; i += 1) {
    const spec = fileSpecs[i];
    if (!spec) continue;
    const format = spec.format ?? defaultFormat;
    const hash = nextHash();
    files.push(
      await workFileRepo.create(
        workFileInput(work.id, {
          fileName: `obra-${work.id.slice(-6)}-${i + 1}.${format}`,
          format,
          originalFormat: format,
          sourceSha256: hash,
          sha256: hash,
          storageKey: `files/${work.id}-${i + 1}.${format}`,
          label: spec.label,
          number: i + 1,
          sortIndex: i + 1,
          pageCount: format === 'epub' ? null : 24,
          importedAt: new Date(2026, 0, 1 + i).toISOString(),
        }),
      ),
    );
  }

  return { work, files };
}

/** Records a reading session at a fixed local instant, like the readers do (only `Date` is faked). */
async function recordAt(
  when: Date,
  workFileId: string,
  options: { locator?: Locator; fraction?: number; reachedEnd?: boolean } = {},
): Promise<void> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(when);
  try {
    await progressRepo.recordReadingSession({
      workFileId,
      locator: options.locator ?? { type: 'cbz', pageIndex: 0, total: 24 },
      fraction: options.fraction ?? 0.1,
      reachedEnd: options.reachedEnd ?? false,
    });
  } finally {
    vi.useRealTimers();
  }
}

function freezeNow(date: Date): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(date);
}

function renderHistoryPage(): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter([{ path: ROUTES.history, element: <HistoryPage /> }], {
    initialEntries: [ROUTES.history],
  });
  render(
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>,
  );
  return router;
}

interface HistoryFixture {
  percentWork: SeededWork;
  inProgressWork: SeededWork;
  nextWork: SeededWork;
  singleFinished: SeededWork;
  rereadWork: SeededWork;
}

async function seedHistoryFixture(): Promise<HistoryFixture> {
  // 14:30 today, 50% of an EPUB: newest read.
  const percentWork = await seedWork('Estrela do Sul', 'book', [{ label: 'Livro Único' }]);
  await recordAt(new Date(2026, 2, 10, 14, 30), percentWork.files[0]!.id, {
    locator: { type: 'epub', cfi: 'epubcfi(/6/4!/4/2)', fraction: 0.5 },
    fraction: 0.5,
  });

  // Cap. 1 finished yesterday; Cap. 2 in progress at 13:00 today.
  const inProgressWork = await seedWork('Crônicas da Neblina', 'manga', [
    { label: 'Cap. 1' },
    { label: 'Cap. 2' },
    { label: 'Cap. 3' },
  ]);
  await recordAt(new Date(2026, 2, 9, 20, 0), inProgressWork.files[0]!.id, {
    reachedEnd: true,
    fraction: 1,
  });
  await recordAt(new Date(2026, 2, 10, 13, 0), inProgressWork.files[1]!.id, {
    locator: { type: 'cbz', pageIndex: 3, total: 24 },
    fraction: 4 / 24,
  });

  // Cap. 1 finished at 11:00 today, Cap. 2 is the next unread file.
  const nextWork = await seedWork('Guardiões da Aurora', 'manga', [
    { label: 'Cap. 1' },
    { label: 'Cap. 2' },
    { label: 'Cap. 3' },
  ]);
  await recordAt(new Date(2026, 2, 10, 11, 0), nextWork.files[0]!.id, {
    reachedEnd: true,
    fraction: 1,
  });

  // Single file, finished at 09:00 today: no second line.
  const singleFinished = await seedWork('Cartas de Inverno', 'book', [
    { label: 'Cartas de Inverno' },
  ]);
  await recordAt(new Date(2026, 2, 10, 9, 0), singleFinished.files[0]!.id, {
    reachedEnd: true,
    fraction: 1,
  });

  // Both parts finished, the last one at 23:30 local time yesterday.
  const rereadWork = await seedWork('O Diário do Farol', 'book', [
    { label: 'Parte 1' },
    { label: 'Parte 2' },
  ]);
  await recordAt(new Date(2026, 2, 9, 21, 0), rereadWork.files[0]!.id, {
    reachedEnd: true,
    fraction: 1,
  });
  await recordAt(new Date(2026, 2, 9, 23, 30), rereadWork.files[1]!.id, {
    reachedEnd: true,
    fraction: 1,
  });

  return { percentWork, inProgressWork, nextWork, singleFinished, rereadWork };
}

async function seedThreeSimpleWorks(): Promise<{
  first: SeededWork;
  second: SeededWork;
  third: SeededWork;
}> {
  const first = await seedWork('Primeira Obra', 'manga', [{ label: 'Cap. 1' }]);
  const second = await seedWork('Segunda Obra', 'manga', [{ label: 'Cap. 1' }]);
  const third = await seedWork('Terceira Obra', 'manga', [{ label: 'Cap. 1' }]);
  await recordAt(new Date(2026, 2, 10, 14, 0), first.files[0]!.id, { fraction: 0.1 });
  await recordAt(new Date(2026, 2, 10, 13, 0), second.files[0]!.id, { fraction: 0.1 });
  await recordAt(new Date(2026, 2, 10, 12, 0), third.files[0]!.id, { fraction: 0.1 });
  return { first, second, third };
}

function buildSnapshot(count: number): HistorySnapshot {
  const base = new Date(2026, 2, 10, 12, 0, 0).getTime();
  const works: Work[] = [];
  const files: WorkFile[] = [];
  const progress: Progress[] = [];

  for (let i = 0; i < count; i += 1) {
    const iso = new Date(base - i * 1000).toISOString();
    const workId = `work-${i}`;
    works.push({
      id: workId,
      ownerId: null,
      title: `Obra ${i}`,
      sortTitle: `obra ${i}`,
      seriesKey: null,
      kind: 'manga',
      authors: [],
      description: null,
      genres: [],
      year: null,
      coverKey: null,
      lastReadAt: iso,
      hiddenFromHistoryAt: null,
      source: { type: 'local' },
      ...defaultWorkFields(),
      createdAt: iso,
      updatedAt: iso,
      deletedAt: null,
    });
    files.push({
      id: `file-${i}`,
      ownerId: null,
      workId,
      fileName: `obra-${i}.cbz`,
      format: 'cbz',
      originalFormat: 'cbz',
      sizeBytes: 1024,
      sourceSha256: 'a'.repeat(64),
      sha256: 'a'.repeat(64),
      storageKey: `files/${i}.cbz`,
      coverKey: null,
      label: `Cap. ${i + 1}`,
      title: null,
      number: 1,
      volume: null,
      sortIndex: 1,
      pageCount: 24,
      importedAt: iso,
      createdAt: iso,
      updatedAt: iso,
      deletedAt: null,
    });
    progress.push({
      id: `progress-${i}`,
      ownerId: null,
      workId,
      workFileId: `file-${i}`,
      locator: { type: 'cbz', pageIndex: 1, total: 24 },
      fraction: 2 / 24,
      completed: false,
      lastReadAt: iso,
      createdAt: iso,
      updatedAt: iso,
      deletedAt: null,
    });
  }

  return { works, files, progress };
}

/** Writes more works than History shows (ACTIVITY_LIMIT), all visible and all with one read file. */
async function seedManyHistory(count: number): Promise<void> {
  const base = new Date(2026, 2, 10, 14, 0, 0).getTime();
  const works: Work[] = [];
  const files: WorkFile[] = [];
  const progress: Progress[] = [];

  for (let i = 0; i < count; i += 1) {
    const iso = new Date(base - i * 1000).toISOString();
    const suffix = i.toString(16).padStart(12, '0');
    const workId = `01950000-0000-7000-8000-${suffix}`;
    const fileId = `01950000-0001-7000-8000-${suffix}`;
    const progressId = `01950000-0002-7000-8000-${suffix}`;
    works.push({
      id: workId,
      ownerId: null,
      title: `Obra ${i}`,
      sortTitle: `obra ${i}`,
      seriesKey: null,
      kind: 'manga',
      authors: [],
      description: null,
      genres: [],
      year: null,
      coverKey: null,
      lastReadAt: iso,
      hiddenFromHistoryAt: null,
      source: { type: 'local' },
      ...defaultWorkFields(),
      createdAt: iso,
      updatedAt: iso,
      deletedAt: null,
    });
    files.push({
      id: fileId,
      ownerId: null,
      workId,
      fileName: `obra-${i}.cbz`,
      format: 'cbz',
      originalFormat: 'cbz',
      sizeBytes: 1024,
      sourceSha256: 'a'.repeat(64),
      sha256: 'a'.repeat(64),
      storageKey: `files/${i}.cbz`,
      coverKey: null,
      label: 'Cap. 1',
      title: null,
      number: 1,
      volume: null,
      sortIndex: 1,
      pageCount: 24,
      importedAt: iso,
      createdAt: iso,
      updatedAt: iso,
      deletedAt: null,
    });
    progress.push({
      id: progressId,
      ownerId: null,
      workId,
      workFileId: fileId,
      locator: { type: 'cbz', pageIndex: 1, total: 24 },
      fraction: 2 / 24,
      completed: false,
      lastReadAt: iso,
      createdAt: iso,
      updatedAt: iso,
      deletedAt: null,
    });
  }

  await db.transaction('rw', [db.works, db.workFiles, db.progress], async () => {
    await db.works.bulkAdd(works);
    await db.workFiles.bulkAdd(files);
    await db.progress.bulkAdd(progress);
  });
}

function mockSheetViewport(): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === SHEET_QUERY,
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

/** Rows of the day lists, without the accessibility-tree walk that is slow with 200 of them. */
function historyRows(): NodeListOf<Element> {
  return document.querySelectorAll('section ul > li');
}

/**
 * Turns of the event loop, not a delay: a loading timer already due fires in the first one, and the
 * effects that cancel it, or the skeleton it asks for, are done by the end of the second.
 */
async function settleLoadingTimer(): Promise<void> {
  for (let turn = 0; turn < 2; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve));
    });
  }
}

/**
 * Drawing 200 rows can outlast the 200 ms loading delay, and the skeleton then covers the list that
 * was already there (and would take an open dialog with it). Waits for the list that stays.
 */
async function waitForFinalList(count: number): Promise<void> {
  await screen.findByText('Hoje', { selector: 'h2' });
  await settleLoadingTimer();
  await waitFor(() => {
    expect(screen.queryByText('Carregando o Histórico')).not.toBeInTheDocument();
    expect(historyRows()).toHaveLength(count);
  });
}

async function openRemoveMenu(title: string): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: `Mais opções de ${title}` }));
  return screen.findByRole('menu');
}

async function removeViaMenu(title: string): Promise<void> {
  const menu = await openRemoveMenu(title);
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Remover do histórico' }));
}

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(async () => {
  vi.useRealTimers();
  hashCounter = 1;
  window.localStorage.clear();
  await resetDbForTests();
  await initAppSettings();
  setFileStore(new MemoryFileStore());
  mockViewport(true);

  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };

  const real = realHooks.useHistorySnapshot;
  if (real !== null) {
    vi.mocked(useHistorySnapshot).mockReset();
    vi.mocked(useHistorySnapshot).mockImplementation(real);
  }
});

afterEach(() => {
  vi.useRealTimers();
  setFileStore(null);
  vi.unstubAllGlobals();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

describe('HistoryPage (/historico)', () => {
  it('keeps the heading while loading: no empty state, no list, no skeleton at 100 ms', () => {
    vi.mocked(useHistorySnapshot).mockReturnValue(undefined);
    vi.useFakeTimers();
    renderHistoryPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Histórico' })).toBeInTheDocument();
    expect(screen.queryByText('Nenhuma leitura ainda')).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText('Mostrando os 200 mais recentes.')).not.toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(screen.getByRole('heading', { level: 1, name: 'Histórico' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(document.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
  });

  it('shows the activity skeleton past 200 ms while keeping the heading visible', () => {
    vi.mocked(useHistorySnapshot).mockReturnValue(undefined);
    vi.useFakeTimers();
    renderHistoryPage();

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(document.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);

    act(() => {
      vi.advanceTimersByTime(800);
    });

    expect(screen.getByRole('heading', { level: 1, name: 'Histórico' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Carregando o Histórico');
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    // The fake rows never enter the accessibility tree as a list.
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows the empty state and navigates to the library', async () => {
    const router = await renderApp(ROUTES.history);

    expect(await screen.findByRole('heading', { level: 1, name: 'Histórico' })).toBeInTheDocument();
    expect(await screen.findByText('Nenhuma leitura ainda')).toBeInTheDocument();
    expect(
      screen.getByText('O que você abrir aparece aqui, na página em que parou.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Limpar histórico' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ir para a Biblioteca' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Biblioteca' }),
    ).toBeInTheDocument();
  });

  it('lists works by last read date, grouped by local day (Hoje / Ontem)', async () => {
    const fixture = await seedHistoryFixture();
    freezeNow(NOW);
    renderHistoryPage();

    const today = await screen.findByRole('region', { name: 'Hoje' });
    const todayItems = within(today).getAllByRole('listitem');
    expect(
      todayItems.map((item) =>
        within(item)
          .getByRole('link', { name: /^Estrela|^Crônicas|^Guardiões|^Cartas/ })
          .getAttribute('href'),
      ),
    ).toEqual([
      workPath(fixture.percentWork.work.id),
      workPath(fixture.inProgressWork.work.id),
      workPath(fixture.nextWork.work.id),
      workPath(fixture.singleFinished.work.id),
    ]);
    expect(
      within(todayItems[0]!)
        .getByRole('link', { name: 'Continuar Estrela do Sul' })
        .getAttribute('href'),
    ).toBe(readerPath(fixture.percentWork.files[0]!.id));
    expect(
      within(todayItems[1]!)
        .getByRole('link', { name: 'Continuar Crônicas da Neblina' })
        .getAttribute('href'),
    ).toBe(readerPath(fixture.inProgressWork.files[1]!.id));
    expect(
      within(todayItems[2]!)
        .getByRole('link', { name: 'Continuar Guardiões da Aurora' })
        .getAttribute('href'),
    ).toBe(readerPath(fixture.nextWork.files[1]!.id));
    expect(
      within(todayItems[3]!)
        .getByRole('link', { name: 'Continuar Cartas de Inverno' })
        .getAttribute('href'),
    ).toBe(readerPath(fixture.singleFinished.files[0]!.id));
    expect(within(todayItems[0]!).getByText('Estrela do Sul')).toBeInTheDocument();
    expect(within(todayItems[3]!).getAllByText('Cartas de Inverno')).toHaveLength(1);

    // The 23:30 local read of yesterday is grouped under "Ontem", never under "Hoje".
    const yesterday = screen.getByRole('region', { name: 'Ontem' });
    const yesterdayItems = within(yesterday).getAllByRole('listitem');
    expect(yesterdayItems).toHaveLength(1);
    expect(within(yesterdayItems[0]!).getByText('O Diário do Farol')).toBeInTheDocument();

    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Hoje', 'Ontem']);
    expect(screen.queryByText(/\.(cbz|epub|pdf)/i)).not.toBeInTheDocument();
  });

  it('shows formatPosition with history style and the time on the row, not on the play button', async () => {
    const fixture = await seedHistoryFixture();
    const pdfWork = await seedWork('Manual de Campo', 'document', [{ label: 'Parte 1' }]);
    await recordAt(new Date(2026, 2, 10, 14, 0), pdfWork.files[0]!.id, {
      locator: { type: 'pdf', pageNumber: 3, total: 10 },
      fraction: 0.3,
    });

    freezeNow(NOW);
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    const cbzRow = screen.getByRole('link', { name: 'Crônicas da Neblina' }).closest('li')!;
    expect(within(cbzRow).getByText('Cap. 2, pág. 4 de 24')).toBeInTheDocument();
    expect(within(cbzRow).getAllByText('Há 2 horas')).toHaveLength(2);
    expect(within(cbzRow).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(within(cbzRow).queryByText(/Próximo:|Ler novamente/)).not.toBeInTheDocument();
    expect(
      within(cbzRow).getByRole('link', { name: 'Continuar Crônicas da Neblina' }),
    ).toHaveAttribute('href', readerPath(fixture.inProgressWork.files[1]!.id));

    const pdfRow = screen.getByRole('link', { name: 'Manual de Campo' }).closest('li')!;
    expect(within(pdfRow).getByText('Parte 1, pág. 3 de 10')).toBeInTheDocument();
    expect(within(pdfRow).getAllByText('Há 1 hora')).toHaveLength(2);
    expect(within(pdfRow).getByRole('link', { name: 'Continuar Manual de Campo' })).toHaveAttribute(
      'href',
      readerPath(pdfWork.files[0]!.id),
    );

    const percentRow = screen.getByRole('link', { name: 'Estrela do Sul' }).closest('li')!;
    expect(within(percentRow).getByText('Livro Único, 50% lido')).toBeInTheDocument();
    expect(within(percentRow).getAllByText('Há 30 min')).toHaveLength(2);
    expect(within(percentRow).queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows Próximo: <label> for a finished last file with unread files and links to the next unread file', async () => {
    const fixture = await seedHistoryFixture();
    freezeNow(NOW);
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    const link = screen.getByRole('link', { name: 'Guardiões da Aurora' });
    expect(link).toHaveAttribute('href', workPath(fixture.nextWork.work.id));
    const row = link.closest('li')!;
    expect(within(row).getByText('Cap. 1, lido')).toBeInTheDocument();
    expect(within(row).getByText('Próximo: Cap. 2')).toBeInTheDocument();
    expect(within(row).getAllByText('Há 4 horas')).toHaveLength(2);
    expect(within(row).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(within(row).queryByRole('img', { name: 'Lido' })).not.toBeInTheDocument();
    expect(
      within(row).getByRole('link', { name: 'Continuar Guardiões da Aurora' }),
    ).toHaveAttribute('href', readerPath(fixture.nextWork.files[1]!.id));
  });

  it('shows Ler novamente and links to the first file when every file is finished', async () => {
    const fixture = await seedHistoryFixture();
    freezeNow(NOW);
    renderHistoryPage();
    const yesterday = await screen.findByRole('region', { name: 'Ontem' });

    const link = within(yesterday).getByRole('link', { name: 'O Diário do Farol' });
    const row = link.closest('li')!;
    expect(within(row).getByText('Parte 2, lido')).toBeInTheDocument();
    expect(within(row).getByText('Ler novamente')).toBeInTheDocument();
    expect(within(row).getAllByText('23:30')).toHaveLength(2);
    expect(within(row).queryByRole('img', { name: 'Lido' })).not.toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'Continuar O Diário do Farol' })).toHaveAttribute(
      'href',
      readerPath(fixture.rereadWork.files[0]!.id),
    );
  });

  it('shows no destination line for a single finished file and links to itself', async () => {
    const fixture = await seedHistoryFixture();
    freezeNow(NOW);
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    const link = screen.getByRole('link', { name: 'Cartas de Inverno' });
    expect(link).toHaveAttribute('href', workPath(fixture.singleFinished.work.id));
    const row = link.closest('li')!;
    expect(within(row).getAllByText('Cartas de Inverno')).toHaveLength(1);
    expect(within(row).getByText('Lido')).toBeInTheDocument();
    expect(within(row).queryByText(/Próximo:|Ler novamente/)).not.toBeInTheDocument();
    expect(within(row).getAllByText('Há 6 horas')).toHaveLength(2);
    expect(within(row).getByRole('link', { name: 'Continuar Cartas de Inverno' })).toHaveAttribute(
      'href',
      readerPath(fixture.singleFinished.files[0]!.id),
    );
  });

  it('removes a row at once without a confirmation dialog, shows the toast, keeps Progress and focuses the next row', async () => {
    const { second } = await seedThreeSimpleWorks();
    const progressBefore = await progressRepo.list();
    const secondProgressBefore = await progressRepo.listByWork(second.work.id);

    freezeNow(NOW);
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    await removeViaMenu('Segunda Obra');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Segunda Obra' })).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Removido do histórico')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // The row that took its place receives focus; focus never falls back to <body>.
    const nextLink = screen.getByRole('link', { name: 'Terceira Obra' });
    await waitFor(() => {
      expect(nextLink).toHaveFocus();
    });
    expect(screen.getByRole('link', { name: 'Primeira Obra' })).toBeInTheDocument();

    // Progress is untouched (the feature never writes Progress); only the work is hidden.
    expect(await progressRepo.list()).toEqual(progressBefore);
    expect(await progressRepo.listByWork(second.work.id)).toEqual(secondProgressBefore);
    const hidden = await workRepo.get(second.work.id);
    expect(hidden?.hiddenFromHistoryAt).not.toBeNull();
    expect(hidden?.lastReadAt).not.toBeNull();
  });

  it('moves focus to the previous row when the last one is removed, and to the heading when the list empties', async () => {
    const first = await seedWork('Primeira Obra', 'manga', [{ label: 'Cap. 1' }]);
    const second = await seedWork('Segunda Obra', 'manga', [{ label: 'Cap. 1' }]);
    await recordAt(new Date(2026, 2, 10, 14, 0), first.files[0]!.id, { fraction: 0.1 });
    await recordAt(new Date(2026, 2, 10, 13, 0), second.files[0]!.id, { fraction: 0.1 });

    freezeNow(NOW);
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    await removeViaMenu('Segunda Obra');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Segunda Obra' })).not.toBeInTheDocument();
    });
    const firstLink = screen.getByRole('link', { name: 'Primeira Obra' });
    await waitFor(() => {
      expect(firstLink).toHaveFocus();
    });

    await removeViaMenu('Primeira Obra');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Primeira Obra' })).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Nenhuma leitura ainda')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Histórico' })).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('hides the work once when the button is clicked again before the row disappears', async () => {
    await seedThreeSimpleWorks();
    const spy = vi.spyOn(workRepo, 'hideFromHistory');

    try {
      freezeNow(NOW);
      renderHistoryPage();
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });

      const trigger = screen.getByRole('button', { name: 'Mais opções de Segunda Obra' });
      await removeViaMenu('Segunda Obra');
      // The write has committed, but the live query has not re-rendered the list yet.
      await spy.mock.results[0]!.value;
      fireEvent.click(trigger);
      fireEvent.click(
        within(await screen.findByRole('menu')).getByRole('menuitem', {
          name: 'Remover do histórico',
        }),
      );

      await waitFor(() => {
        expect(screen.queryByRole('link', { name: 'Segunda Obra' })).not.toBeInTheDocument();
      });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(screen.getAllByText('Removido do histórico')).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('moves a mounted list to Ontem when the minute tick crosses midnight', () => {
    const readAt = new Date(2026, 2, 10, 23, 50, 0).toISOString();
    const snapshot = buildSnapshot(1);
    vi.mocked(useHistorySnapshot).mockReturnValue({
      works: snapshot.works.map((work) => ({ ...work, lastReadAt: readAt })),
      files: snapshot.files,
      progress: snapshot.progress.map((row) => ({ ...row, lastReadAt: readAt })),
    });
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59, 30));
    renderHistoryPage();

    expect(screen.getByRole('heading', { level: 2, name: 'Hoje' })).toBeInTheDocument();
    expect(screen.getAllByText('Há 9 min')).toHaveLength(2);

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(screen.getByRole('heading', { level: 2, name: 'Ontem' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: 'Hoje' })).not.toBeInTheDocument();
    expect(screen.getAllByText('23:50')).toHaveLength(2);
  });

  it('keeps the row, shows the failure toast, and retries hiding successfully', async () => {
    const { second } = await seedThreeSimpleWorks();
    const spy = vi.spyOn(workRepo, 'hideFromHistory').mockRejectedValueOnce(new Error('tx failed'));

    try {
      freezeNow(NOW);
      renderHistoryPage();
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });

      const trigger = screen.getByRole('button', { name: 'Mais opções de Segunda Obra' });
      trigger.focus();
      await removeViaMenu('Segunda Obra');

      expect(await screen.findByText('Não deu para remover do histórico')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Segunda Obra' })).toBeInTheDocument();
      expect(screen.queryByText('Removido do histórico')).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();

      fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

      await waitFor(() => {
        expect(screen.queryByRole('link', { name: 'Segunda Obra' })).not.toBeInTheDocument();
      });
      expect(await screen.findByText('Removido do histórico')).toBeInTheDocument();
      expect(screen.queryByText('Não deu para remover do histórico')).not.toBeInTheDocument();
      expect(spy).toHaveBeenCalledTimes(2);
      expect((await workRepo.get(second.work.id))?.hiddenFromHistoryAt).not.toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it('explains a quota failure and shows retry', async () => {
    const quotaError = Object.assign(new Error('wrapper'), {
      inner: Object.assign(new Error('quota'), { name: 'QuotaExceededError' }),
    });
    const spy = vi.spyOn(workRepo, 'hideFromHistory').mockRejectedValueOnce(quotaError);

    try {
      await seedThreeSimpleWorks();
      freezeNow(NOW);
      renderHistoryPage();
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });

      await removeViaMenu('Segunda Obra');

      expect(await screen.findByText('Não deu para remover do histórico')).toBeInTheDocument();
      expect(
        screen.getByText('O aparelho está sem espaço. Libere espaço e tente de novo.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('undoes hiding: restores the row in place and allows removing it again', async () => {
    const { second } = await seedThreeSimpleWorks();
    freezeNow(NOW);
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    const linksBefore = screen.getAllByRole('link').map((link) => link.getAttribute('href'));

    await removeViaMenu('Segunda Obra');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Segunda Obra' })).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Removido do histórico')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Segunda Obra' })).toBeInTheDocument();
    });
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
      linksBefore,
    );
    expect((await workRepo.get(second.work.id))?.hiddenFromHistoryAt).toBeNull();
    expect(screen.queryByText('Removido do histórico')).not.toBeInTheDocument();

    // Removing the restored row again still works and moves focus to the next row.
    await removeViaMenu('Segunda Obra');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Segunda Obra' })).not.toBeInTheDocument();
    });
    const nextLink = screen.getByRole('link', { name: 'Terceira Obra' });
    await waitFor(() => {
      expect(nextLink).toHaveFocus();
    });
  });

  it('shows undoFailed with a working retry when undoing fails', async () => {
    const { second } = await seedThreeSimpleWorks();
    const spy = vi
      .spyOn(workRepo, 'unhideFromHistory')
      .mockRejectedValueOnce(new Error('tx failed'));

    try {
      freezeNow(NOW);
      renderHistoryPage();
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });

      await removeViaMenu('Segunda Obra');
      await waitFor(() => {
        expect(screen.queryByRole('link', { name: 'Segunda Obra' })).not.toBeInTheDocument();
      });
      await screen.findByText('Removido do histórico');
      fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));

      expect(await screen.findByText('Não deu para desfazer')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Segunda Obra' })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

      await waitFor(() => {
        expect(screen.getByRole('link', { name: 'Segunda Obra' })).toBeInTheDocument();
      });
      expect((await workRepo.get(second.work.id))?.hiddenFromHistoryAt).toBeNull();
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps retry working after leaving the history page', async () => {
    const { second } = await seedThreeSimpleWorks();
    const spy = vi.spyOn(workRepo, 'hideFromHistory').mockRejectedValueOnce(new Error('tx failed'));

    try {
      freezeNow(NOW);
      const router = createMemoryRouter(
        [
          { path: ROUTES.history, element: <HistoryPage /> },
          { path: '/outra', element: <div>Outra página</div> },
        ],
        { initialEntries: [ROUTES.history] },
      );
      render(
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>,
      );
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });

      await removeViaMenu('Segunda Obra');
      expect(await screen.findByText('Não deu para remover do histórico')).toBeInTheDocument();

      await act(async () => {
        await router.navigate('/outra');
      });
      expect(screen.getByText('Outra página')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

      expect(await screen.findByText('Removido do histórico')).toBeInTheDocument();
      expect((await workRepo.get(second.work.id))?.hiddenFromHistoryAt).not.toBeNull();
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps undo working after leaving the history page', async () => {
    const { second } = await seedThreeSimpleWorks();
    freezeNow(NOW);
    const router = createMemoryRouter(
      [
        { path: ROUTES.history, element: <HistoryPage /> },
        { path: '/outra', element: <div>Outra página</div> },
      ],
      { initialEntries: [ROUTES.history] },
    );
    render(
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>,
    );
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    await removeViaMenu('Segunda Obra');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Segunda Obra' })).not.toBeInTheDocument();
    });
    await screen.findByText('Removido do histórico');
    expect((await workRepo.get(second.work.id))?.hiddenFromHistoryAt).not.toBeNull();

    await act(async () => {
      await router.navigate('/outra');
    });
    expect(screen.getByText('Outra página')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));

    await waitFor(async () => {
      expect((await workRepo.get(second.work.id))?.hiddenFromHistoryAt).toBeNull();
    });
  });

  it('opens the row menu and navigates to the work with Abrir obra', async () => {
    const { second } = await seedThreeSimpleWorks();
    freezeNow(NOW);
    const router = createMemoryRouter(
      [
        { path: ROUTES.history, element: <HistoryPage /> },
        { path: ROUTES.work, element: <div>Página da obra</div> },
      ],
      { initialEntries: [ROUTES.history] },
    );
    render(
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>,
    );
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    const menu = await openRemoveMenu('Segunda Obra');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Abrir obra', 'Remover do histórico']);

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Abrir obra' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(workPath(second.work.id));
    });
    expect(screen.getByText('Página da obra')).toBeInTheDocument();
  });

  it('opens the row menu as a sheet on mobile with cover, title, author and plain action buttons', async () => {
    const work = await seedWork('Alvorada', 'book', [{ label: 'Parte 1' }], {
      authors: ['Ana Prado', 'Beto Lima'],
    });
    await recordAt(new Date(2026, 2, 10, 14, 0), work.files[0]!.id, { fraction: 0.2 });
    freezeNow(NOW);
    mockSheetViewport();
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    const trigger = screen.getByRole('button', { name: 'Mais opções de Alvorada' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(trigger);

    const sheet = await screen.findByRole('dialog', { name: 'Alvorada' });
    expect(within(sheet).getByText('Ana Prado, Beto Lima')).toBeInTheDocument();
    expect(within(sheet).getByText('A')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Abrir obra' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Remover do histórico' })).toBeInTheDocument();
    expect(within(sheet).queryByRole('menuitem')).not.toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Alvorada' })).not.toBeInTheDocument();
    });
  });

  it('shows Limpar histórico only with entries, opens a dialog (never a sheet) and Cancelar keeps the list', async () => {
    await seedThreeSimpleWorks();
    freezeNow(NOW);
    const spy = vi.spyOn(workRepo, 'clearHistory');
    try {
      mockSheetViewport();
      renderHistoryPage();
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });

      const clearButton = screen.getByRole('button', { name: 'Limpar histórico' });
      fireEvent.click(clearButton);

      const dialog = await screen.findByRole('dialog', { name: 'Limpar todo o histórico?' });
      expect(
        within(dialog).getByText(
          'A lista some, mas suas obras e a página em que você parou continuam salvas.',
        ),
      ).toBeInTheDocument();
      // Sheet has a drag handle; a Dialog does not, even on a narrow window.
      expect(dialog.querySelector('span[aria-hidden="true"]')).toBeNull();
      expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Limpar histórico' })).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => {
        expect(
          screen.queryByRole('dialog', { name: 'Limpar todo o histórico?' }),
        ).not.toBeInTheDocument();
      });
      expect(spy).not.toHaveBeenCalled();
      expect(screen.getAllByRole('listitem')).toHaveLength(3);
    } finally {
      spy.mockRestore();
    }
  });

  it('clears more than 200 entries, closes the dialog, focuses the heading, shows Histórico limpo and keeps files and progress', async () => {
    await seedManyHistory(ACTIVITY_LIMIT + 5);
    const filesBefore = await db.workFiles.toArray();
    const progressBefore = await db.progress.toArray();
    const worksBefore = await db.works.toArray();
    freezeNow(NOW);
    renderHistoryPage();

    await waitForFinalList(ACTIVITY_LIMIT);
    expect(screen.getByText('Mostrando os 200 mais recentes.')).toBeInTheDocument();

    const header = screen.getByText('Histórico', { selector: 'h1' }).closest('header')!;
    fireEvent.click(within(header).getByRole('button', { name: 'Limpar histórico' }));
    const title = await screen.findByText('Limpar todo o histórico?', { selector: 'h2' });
    const dialog = title.closest('dialog')!;
    expect(dialog).toHaveAccessibleName('Limpar todo o histórico?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Limpar histórico' }));

    await waitFor(() => {
      expect(dialog).toHaveAttribute('hidden');
    });
    expect(
      screen.queryByRole('dialog', { name: 'Limpar todo o histórico?' }),
    ).not.toBeInTheDocument();
    const clearedToast = await screen.findByText('Histórico limpo');
    const toastCard = clearedToast.closest('[role="status"]');
    expect(toastCard).not.toBeNull();
    expect(within(toastCard as HTMLElement).queryByRole('button')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(historyRows()).toHaveLength(0);
    });
    expect(screen.getByText('Nenhuma leitura ainda')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Limpar histórico' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Histórico' })).toHaveFocus();

    const worksAfter = await db.works.toArray();
    expect(worksAfter).toHaveLength(ACTIVITY_LIMIT + 5);
    expect(worksAfter.every((work) => work.hiddenFromHistoryAt !== null)).toBe(true);
    expect(
      worksAfter.map((work) => [work.id, work.title, work.lastReadAt, work.deletedAt]),
    ).toEqual(worksBefore.map((work) => [work.id, work.title, work.lastReadAt, work.deletedAt]));
    expect(await db.workFiles.toArray()).toEqual(filesBefore);
    expect(await db.progress.toArray()).toEqual(progressBefore);
  });

  it('keeps the dialog busy and ignores a second confirm while clearing', async () => {
    await seedThreeSimpleWorks();
    const original = workRepo.clearHistory.bind(workRepo);
    let resolveClear!: () => void;
    const pending = new Promise<void>((resolve) => {
      resolveClear = resolve;
    });
    const spy = vi.spyOn(workRepo, 'clearHistory').mockImplementationOnce(async () => {
      await pending;
      await original();
    });

    try {
      freezeNow(NOW);
      renderHistoryPage();
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });

      fireEvent.click(screen.getByRole('button', { name: 'Limpar histórico' }));
      const dialog = await screen.findByRole('dialog', { name: 'Limpar todo o histórico?' });
      const confirm = within(dialog).getByRole('button', { name: 'Limpar histórico' });
      const cancel = within(dialog).getByRole('button', { name: 'Cancelar' });

      fireEvent.click(confirm);
      await waitFor(() => {
        expect(confirm).toHaveAttribute('aria-busy', 'true');
      });
      expect(cancel).toBeDisabled();
      fireEvent.click(confirm);
      fireEvent.click(confirm);
      expect(spy).toHaveBeenCalledTimes(1);

      resolveClear();
      await waitFor(() => {
        expect(
          screen.queryByRole('dialog', { name: 'Limpar todo o histórico?' }),
        ).not.toBeInTheDocument();
      });
      expect(await screen.findByText('Nenhuma leitura ainda')).toBeInTheDocument();
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('shows clearHistoryFailed with quota description and retries clearing', async () => {
    await seedThreeSimpleWorks();
    const quotaError = Object.assign(new Error('wrapper'), {
      inner: Object.assign(new Error('quota'), { name: 'QuotaExceededError' }),
    });
    const spy = vi.spyOn(workRepo, 'clearHistory').mockRejectedValueOnce(quotaError);

    try {
      freezeNow(NOW);
      renderHistoryPage();
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });

      fireEvent.click(screen.getByRole('button', { name: 'Limpar histórico' }));
      const dialog = await screen.findByRole('dialog', { name: 'Limpar todo o histórico?' });
      const confirm = within(dialog).getByRole('button', { name: 'Limpar histórico' });
      fireEvent.click(confirm);

      expect(await screen.findByText('Não deu para limpar o histórico')).toBeInTheDocument();
      expect(
        screen.getByText('O aparelho está sem espaço. Libere espaço e tente de novo.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Limpar todo o histórico?' })).toBeInTheDocument();
      expect(screen.getAllByRole('listitem')).toHaveLength(3);
      await waitFor(() => {
        expect(confirm).not.toHaveAttribute('aria-busy');
      });

      fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

      await waitFor(() => {
        expect(
          screen.queryByRole('dialog', { name: 'Limpar todo o histórico?' }),
        ).not.toBeInTheDocument();
      });
      expect(await screen.findByText('Nenhuma leitura ainda')).toBeInTheDocument();
      expect(await screen.findByText('Histórico limpo')).toBeInTheDocument();
      expect(screen.queryByText('Não deu para limpar o histórico')).not.toBeInTheDocument();
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });

  it('closes every open Desfazer toast from this and an earlier visit when clearing succeeds', async () => {
    await seedThreeSimpleWorks();
    freezeNow(NOW);
    const router = createMemoryRouter(
      [
        { path: ROUTES.history, element: <HistoryPage /> },
        { path: '/outra', element: <div>Outra página</div> },
      ],
      { initialEntries: [ROUTES.history] },
    );
    render(
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>,
    );
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    await removeViaMenu('Primeira Obra');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Primeira Obra' })).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Removido do histórico')).toBeInTheDocument();

    await act(async () => {
      await router.navigate('/outra');
    });
    expect(screen.getByText('Outra página')).toBeInTheDocument();
    await act(async () => {
      await router.navigate(ROUTES.history);
    });
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    await removeViaMenu('Segunda Obra');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Segunda Obra' })).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getAllByText('Removido do histórico')).toHaveLength(2);
    });
    expect(screen.getAllByRole('button', { name: 'Desfazer' })).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Limpar histórico' }));
    const dialog = await screen.findByRole('dialog', { name: 'Limpar todo o histórico?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Limpar histórico' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Limpar todo o histórico?' }),
      ).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Nenhuma leitura ainda')).toBeInTheDocument();
    expect(await screen.findByText('Histórico limpo')).toBeInTheDocument();
    expect(screen.queryAllByText('Removido do histórico')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Desfazer' })).not.toBeInTheDocument();
  });

  it('does not show an undo toast for a removal still in flight after clearing succeeds', async () => {
    await seedThreeSimpleWorks();
    let resolveHide!: () => void;
    const pending = new Promise<void>((resolve) => {
      resolveHide = resolve;
    });
    const spy = vi.spyOn(workRepo, 'hideFromHistory').mockImplementationOnce(() => pending);

    try {
      freezeNow(NOW);
      renderHistoryPage();
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });

      await removeViaMenu('Segunda Obra');
      expect(screen.queryByText('Removido do histórico')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Limpar histórico' }));
      const dialog = await screen.findByRole('dialog', { name: 'Limpar todo o histórico?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Limpar histórico' }));

      await waitFor(() => {
        expect(
          screen.queryByRole('dialog', { name: 'Limpar todo o histórico?' }),
        ).not.toBeInTheDocument();
      });
      expect(await screen.findByText('Nenhuma leitura ainda')).toBeInTheDocument();
      expect(await screen.findByText('Histórico limpo')).toBeInTheDocument();

      await act(async () => {
        resolveHide();
        await pending;
      });

      expect(screen.queryByText('Removido do histórico')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Desfazer' })).not.toBeInTheDocument();
      expect(screen.getByText('Histórico limpo')).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it.each([
    ['is dropped when the clearing works', true],
    ['still brings the work back when the clearing fails', false],
  ])('Desfazer clicked during a clearing %s', async (_name, works) => {
    await seedThreeSimpleWorks();
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const clearHistory = workRepo.clearHistory.bind(workRepo);
    const clearSpy = vi.spyOn(workRepo, 'clearHistory').mockImplementationOnce(async () => {
      await gate;
      if (!works) throw new Error('clear failed');
      await clearHistory();
    });
    const undoSpy = vi.spyOn(workRepo, 'unhideFromHistory');

    try {
      freezeNow(NOW);
      renderHistoryPage();
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });
      await removeViaMenu('Primeira Obra');
      const undo = await screen.findByRole('button', { name: 'Desfazer' });

      fireEvent.click(screen.getByRole('button', { name: 'Limpar histórico' }));
      const dialog = await screen.findByRole('dialog', { name: 'Limpar todo o histórico?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Limpar histórico' }));
      fireEvent.click(undo);
      expect(undoSpy).not.toHaveBeenCalled();
      await act(async () => {
        finish();
        await gate;
      });

      if (works) {
        expect(await screen.findByText('Histórico limpo')).toBeInTheDocument();
        expect(await screen.findByText('Nenhuma leitura ainda')).toBeInTheDocument();
        expect(undoSpy).not.toHaveBeenCalled();
        const stored = await db.works.toArray();
        expect(stored.every((work) => work.hiddenFromHistoryAt !== null)).toBe(true);
      } else {
        expect(await screen.findByText('Não deu para limpar o histórico')).toBeInTheDocument();
        await waitFor(() => {
          expect(document.querySelectorAll('section ul > li')).toHaveLength(3);
        });
        expect(undoSpy).toHaveBeenCalledTimes(1);
        fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
        await waitFor(() => {
          expect(dialog).toHaveAttribute('hidden');
        });
      }
    } finally {
      clearSpy.mockRestore();
      undoSpy.mockRestore();
    }
  });

  it('shows the cap footer when the snapshot hits ACTIVITY_LIMIT', () => {
    vi.mocked(useHistorySnapshot).mockReturnValue(buildSnapshot(ACTIVITY_LIMIT));
    freezeNow(NOW);
    renderHistoryPage();

    expect(screen.getByText('Mostrando os 200 mais recentes.')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(ACTIVITY_LIMIT);
  });

  it('does not show the cap footer below ACTIVITY_LIMIT', () => {
    vi.mocked(useHistorySnapshot).mockReturnValue(buildSnapshot(ACTIVITY_LIMIT - 1));
    freezeNow(NOW);
    renderHistoryPage();

    expect(screen.getAllByRole('listitem')).toHaveLength(ACTIVITY_LIMIT - 1);
    expect(screen.queryByText('Mostrando os 200 mais recentes.')).not.toBeInTheDocument();
  });
});

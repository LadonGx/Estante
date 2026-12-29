import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouterProvider, createMemoryRouter } from 'react-router';
import {
  toSortTitle,
  type FileFormat,
  type Work,
  type WorkFile,
  type WorkKind,
  defaultWorkFields,
} from '@estante/shared';
import { readerPath, ROUTES, workPath } from '../../app/routes';
import { mockViewport, renderApp } from '../../app/test-utils';
import { SHEET_QUERY } from '../../app/use-media-query';
import { initAppSettings } from '../../data/app-settings-init';
import { resetDbForTests } from '../../data/db';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import {
  ACTIVITY_LIMIT,
  useNewFilesSnapshot,
  workFileRepo,
  workRepo,
  type NewFilesSnapshot,
} from '../../data/repos';
import { workFileInput, workInput } from '../../data/repos/test-fixtures';
import { IconStar, ToastProvider } from '../../ui';
import { NewPage } from './new-page';

const realHooks = vi.hoisted(() => ({
  useNewFilesSnapshot: null as
    null | (() => import('../../data/repos').NewFilesSnapshot | undefined),
}));

vi.mock('../../data/repos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../data/repos')>();
  realHooks.useNewFilesSnapshot = actual.useNewFilesSnapshot;
  return {
    ...actual,
    useNewFilesSnapshot: vi.fn(actual.useNewFilesSnapshot),
  };
});

/** Local time, so the tests never depend on the machine's time zone. */
const NOW = new Date(2026, 3, 20, 18, 0, 0);

let hashCounter = 1;

function nextHash(): string {
  const hex = hashCounter.toString(16).padStart(64, '0');
  hashCounter += 1;
  return hex;
}

interface SeedFileSpec {
  label: string;
  title?: string | null;
  format?: FileFormat;
  importedAt: Date;
  sortIndex?: number;
  fileName?: string;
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
          fileName: spec.fileName ?? `obra-${work.id.slice(-6)}-${i + 1}.${format}`,
          format,
          originalFormat: format,
          sourceSha256: hash,
          sha256: hash,
          storageKey: `files/${work.id}-${i + 1}.${format}`,
          label: spec.label,
          title: spec.title ?? null,
          number: i + 1,
          sortIndex: spec.sortIndex ?? i + 1,
          pageCount: format === 'epub' ? null : 24,
          importedAt: spec.importedAt.toISOString(),
        }),
      ),
    );
  }

  return { work, files };
}

function freezeNow(date: Date): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(date);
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

function renderNewPage(): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter([{ path: ROUTES.new, element: <NewPage /> }], {
    initialEntries: [ROUTES.new],
  });
  render(
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>,
  );
  return router;
}

function rowOf(link: HTMLElement): HTMLElement {
  const row = link.closest('li');
  if (row === null) throw new Error('Expected a row around the link');
  return row;
}

interface NewFixture {
  alvorada: SeededWork;
  bruma: SeededWork;
  zefiro: SeededWork;
  manual: SeededWork;
}

async function seedNewFixture(): Promise<NewFixture> {
  // Today 17:30: single book file whose label equals the work title (label omitted).
  const alvorada = await seedWork('Alvorada', 'book', [
    { label: 'Alvorada', importedAt: new Date(2026, 3, 20, 17, 30) },
  ]);

  // Today 14:59:59: a batch imported in the same second, stamped a few milliseconds apart like
  // the import queue does (newest last), with work sortTitle as the tie-breaker.
  const bruma = await seedWork('Bruma', 'comic', [
    { label: 'Bruma', importedAt: new Date(2026, 3, 20, 14, 59, 59, 40) },
  ]);
  const batchTime = new Date(2026, 3, 20, 14, 59, 59, 420);
  const lastInBatch = new Date(2026, 3, 20, 14, 59, 59, 910);
  // Created out of reading order (Cap. 2 first) so the test proves compareWorkFiles sorts them.
  const zefiroCap2 = await seedWork('Zéfiro', 'manga', [
    {
      label: 'Cap. 2',
      importedAt: batchTime,
      sortIndex: 2,
      fileName: 'zefiro-cap-2.cbz',
    },
  ]);
  const zefiroCap1 = await workFileRepo.create(
    workFileInput(zefiroCap2.work.id, {
      fileName: 'zefiro-cap-1.cbz',
      label: 'Cap. 1',
      sortIndex: 1,
      importedAt: lastInBatch.toISOString(),
      sourceSha256: nextHash(),
      sha256: nextHash(),
      storageKey: `files/${zefiroCap2.work.id}-1.cbz`,
    }),
  );
  const zefiro: SeededWork = {
    work: zefiroCap2.work,
    files: [zefiroCap1, zefiroCap2.files[0]!],
  };

  // Yesterday 22:00: single document file whose label differs from the title (label shown).
  const manual = await seedWork('Manual de Campo', 'document', [
    { label: 'Parte 1', importedAt: new Date(2026, 3, 19, 22, 0) },
  ]);

  return { alvorada, bruma, zefiro, manual };
}

function buildSnapshot(count: number): NewFilesSnapshot {
  const base = new Date(2026, 3, 20, 12, 0, 0).getTime();
  const works: Work[] = [];
  const files: WorkFile[] = [];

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
      lastReadAt: null,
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
  }

  return { files, works, firstFileIds: new Set(files.map((file) => file.id)) };
}

/** A snapshot at the cap: one work has more than 200 files (its first is off screen), another has one. */
function buildCappedSnapshotWithHiddenFirst(): NewFilesSnapshot {
  const base = new Date(2026, 3, 20, 12, 0, 0).getTime();
  const longWork: Work = {
    id: 'work-long',
    ownerId: null,
    title: 'Série Longa',
    sortTitle: 'serie longa',
    seriesKey: null,
    kind: 'manga',
    authors: [],
    description: null,
    genres: [],
    year: null,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
    createdAt: new Date(base).toISOString(),
    updatedAt: new Date(base).toISOString(),
    deletedAt: null,
  };
  const singleWork: Work = {
    ...longWork,
    id: 'work-single',
    title: 'Obra Única',
    sortTitle: 'obra unica',
  };

  const files: WorkFile[] = [];
  for (let i = 0; i < ACTIVITY_LIMIT - 1; i += 1) {
    const iso = new Date(base - i * 1000).toISOString();
    files.push({
      id: `file-long-${i}`,
      ownerId: null,
      workId: longWork.id,
      fileName: `serie-${i}.cbz`,
      format: 'cbz',
      originalFormat: 'cbz',
      sizeBytes: 1024,
      sourceSha256: 'a'.repeat(64),
      sha256: 'a'.repeat(64),
      storageKey: `files/long-${i}.cbz`,
      coverKey: null,
      label: `Cap. ${i + 1}`,
      title: null,
      number: i + 1,
      volume: null,
      sortIndex: i + 1,
      pageCount: 24,
      importedAt: iso,
      createdAt: iso,
      updatedAt: iso,
      deletedAt: null,
    });
  }

  const singleIso = new Date(2026, 3, 20, 17, 30).toISOString();
  const singleFile: WorkFile = {
    id: 'file-single',
    ownerId: null,
    workId: singleWork.id,
    fileName: 'unica.cbz',
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 1024,
    sourceSha256: 'b'.repeat(64),
    sha256: 'b'.repeat(64),
    storageKey: 'files/unica.cbz',
    coverKey: null,
    label: 'Parte 1',
    title: null,
    number: 1,
    volume: null,
    sortIndex: 1,
    pageCount: 24,
    importedAt: singleIso,
    createdAt: singleIso,
    updatedAt: singleIso,
    deletedAt: null,
  };
  files.unshift(singleFile);

  return {
    files,
    works: [longWork, singleWork],
    // The first file of the long work is older than the 200 newest and is not in `files`.
    firstFileIds: new Set(['file-long-hidden-first', singleFile.id]),
  };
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

  const real = realHooks.useNewFilesSnapshot;
  if (real !== null) {
    vi.mocked(useNewFilesSnapshot).mockReset();
    vi.mocked(useNewFilesSnapshot).mockImplementation(real);
  }
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setFileStore(null);
  vi.unstubAllGlobals();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

describe('NewPage (/novos)', () => {
  it('keeps the heading while loading: no empty state, no list, no skeleton at 100 ms', () => {
    vi.mocked(useNewFilesSnapshot).mockReturnValue(undefined);
    vi.useFakeTimers();
    renderNewPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Novos' })).toBeInTheDocument();
    expect(screen.queryByText('Nenhum arquivo importado ainda')).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText('Mostrando os 200 mais recentes.')).not.toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(screen.getByRole('heading', { level: 1, name: 'Novos' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(document.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
  });

  it('shows the activity skeleton past 200 ms while keeping the heading visible', () => {
    vi.mocked(useNewFilesSnapshot).mockReturnValue(undefined);
    vi.useFakeTimers();
    renderNewPage();

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(document.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);

    act(() => {
      vi.advanceTimersByTime(800);
    });

    expect(screen.getByRole('heading', { level: 1, name: 'Novos' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Carregando Novos');
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    // The fake rows never enter the accessibility tree as a list.
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows the empty state and navigates to the import page', async () => {
    const router = await renderApp(ROUTES.new);

    expect(screen.getByRole('heading', { level: 1, name: 'Novos' })).toBeInTheDocument();
    expect(await screen.findByText('Nenhum arquivo importado ainda')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivos' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/importar');
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Importar' })).toBeInTheDocument();
  });

  it('uses the navigation star in the empty state', async () => {
    await renderApp(ROUTES.new);

    const title = await screen.findByText('Nenhum arquivo importado ainda');
    const icon = title.parentElement?.querySelector('svg');
    expect(icon).not.toBeNull();

    const { container } = render(<IconStar size={28} />);
    expect(icon?.outerHTML).toBe(container.querySelector('svg')?.outerHTML);
  });

  it('lists files by importedAt desc with stable same-second ties, day groups and label rules', async () => {
    const fixture = await seedNewFixture();
    freezeNow(NOW);
    renderNewPage();

    const today = await screen.findByRole('region', { name: 'Hoje' });
    const todayItems = within(today).getAllByRole('listitem');
    const todayRows = todayItems.map((item) =>
      within(item).getByRole('link', { name: /^Zéfiro$|^Bruma$|^Alvorada$/ }),
    );

    // Alvorada 17:30, then the 14:59:59 batch ordered by work.sortTitle (Bruma, Zéfiro) and
    // compareWorkFiles (Cap. 1 before Cap. 2, despite creation order).
    expect(todayRows.map((link) => link.getAttribute('href'))).toEqual([
      workPath(fixture.alvorada.work.id),
      workPath(fixture.bruma.work.id),
      workPath(fixture.zefiro.work.id),
      workPath(fixture.zefiro.work.id),
    ]);

    const alvorada = todayItems[0]!;
    // Single file with label equal to the title: label omitted; only the desktop detail says nova.
    expect(within(alvorada).getAllByText('Alvorada')).toHaveLength(1);
    expect(within(alvorada).getAllByText('Obra nova')).toHaveLength(2);
    expect(within(alvorada).getByText('Há 30 min')).toBeInTheDocument();
    expect(within(alvorada).getByText('Importado há 30 min')).toBeInTheDocument();
    expect(alvorada.textContent).not.toContain('·');

    const bruma = todayItems[1]!;
    expect(within(bruma).getAllByText('Bruma')).toHaveLength(1);
    expect(within(bruma).getAllByText('Obra nova')).toHaveLength(2);
    expect(within(bruma).getByText('Há 3 horas')).toBeInTheDocument();
    expect(within(bruma).getByText('Importado há 3 horas')).toBeInTheDocument();

    // Both Zéfiro files show their labels; only the first file ever imported is "obra nova".
    const zefiroCap1 = todayItems[2]!;
    expect(within(zefiroCap1).getByText('Zéfiro')).toBeInTheDocument();
    expect(within(zefiroCap1).getByText('Cap. 1')).toBeInTheDocument();
    expect(within(zefiroCap1).getByText(', obra nova')).toBeInTheDocument();
    expect(within(zefiroCap1).getByText('Há 3 horas')).toBeInTheDocument();
    expect(within(zefiroCap1).getByText('Obra nova')).toBeInTheDocument();
    expect(within(zefiroCap1).getByText('Importado há 3 horas')).toBeInTheDocument();
    expect(zefiroCap1.textContent).not.toContain('·');

    const zefiroCap2 = todayItems[3]!;
    expect(within(zefiroCap2).getByText('Zéfiro')).toBeInTheDocument();
    expect(within(zefiroCap2).getByText('Cap. 2')).toBeInTheDocument();
    expect(within(zefiroCap2).queryByText(/obra nova/i)).not.toBeInTheDocument();
    expect(within(zefiroCap2).getByText('Há 3 horas')).toBeInTheDocument();
    expect(within(zefiroCap2).getByText('Importado há 3 horas')).toBeInTheDocument();

    // Yesterday: single file whose label differs from the title keeps the label.
    const yesterday = screen.getByRole('region', { name: 'Ontem' });
    const yesterdayItems = within(yesterday).getAllByRole('listitem');
    expect(yesterdayItems).toHaveLength(1);
    const manual = yesterdayItems[0]!;
    const manualLink = within(manual).getByRole('link', { name: 'Manual de Campo' });
    expect(manualLink).toHaveAttribute('href', workPath(fixture.manual.work.id));
    expect(within(manual).getByText('Manual de Campo')).toBeInTheDocument();
    expect(within(manual).getByText('Parte 1')).toBeInTheDocument();
    expect(within(manual).getByText(', obra nova')).toBeInTheDocument();
    expect(within(manual).getAllByText('22:00')).toHaveLength(2);
    expect(within(manual).getByText('Obra nova')).toBeInTheDocument();

    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Hoje', 'Ontem']);
    expect(screen.queryByText(/\.(cbz|epub|pdf)/i)).not.toBeInTheDocument();
  });

  it('shows the file title after the label, once, skipping a title equal to the label or work', async () => {
    await seedWork('Atlas', 'manga', [
      {
        label: 'Cap. 5',
        title: 'O Observatório',
        importedAt: new Date(2026, 3, 20, 16, 0),
      },
      { label: 'Cap. 6', title: 'Cap. 6', importedAt: new Date(2026, 3, 20, 17, 0) },
      { label: 'Cap. 7', title: 'Atlas', importedAt: new Date(2026, 3, 20, 17, 30) },
      { label: 'Cap. 8', title: '  ', importedAt: new Date(2026, 3, 20, 17, 45) },
    ]);
    freezeNow(NOW);
    renderNewPage();

    const today = await screen.findByRole('region', { name: 'Hoje' });
    const items = within(today).getAllByRole('listitem');
    expect(items).toHaveLength(4);

    // Newest first: Cap. 8, Cap. 7, Cap. 6, Cap. 5 (the first file ever imported is Cap. 5).
    const cap8 = items[0]!;
    expect(within(cap8).getByText('Cap. 8')).toBeInTheDocument();
    expect(within(cap8).queryByText(/obra nova/i)).not.toBeInTheDocument();

    const cap7 = items[1]!;
    expect(within(cap7).getByText('Cap. 7')).toBeInTheDocument();
    expect(within(cap7).queryByText(/Cap\. 7, Atlas/)).not.toBeInTheDocument();
    expect(within(cap7).queryByText(/obra nova/i)).not.toBeInTheDocument();

    const cap6 = items[2]!;
    expect(within(cap6).getByText('Cap. 6')).toBeInTheDocument();
    expect(within(cap6).queryByText(/Cap\. 6, Cap\. 6/)).not.toBeInTheDocument();
    expect(within(cap6).queryByText(/obra nova/i)).not.toBeInTheDocument();

    const cap5 = items[3]!;
    expect(within(cap5).getByText('Cap. 5, O Observatório')).toBeInTheDocument();
    expect(within(cap5).getByText(', obra nova')).toBeInTheDocument();
    expect(within(cap5).getByText('Obra nova')).toBeInTheDocument();
    expect(within(cap5).getByText('Importado há 2 horas')).toBeInTheDocument();
  });

  it('row opens the work, play opens that file, and the menu navigates or shows details of that file only', async () => {
    const observatorio = await seedWork('Observatório', 'manga', [
      {
        label: 'Cap. 1',
        importedAt: new Date(2026, 3, 20, 16, 0),
        fileName: 'observatorio-1.cbz',
      },
      {
        label: 'Cap. 2',
        importedAt: new Date(2026, 3, 20, 17, 0),
        fileName: 'observatorio-2.cbz',
      },
    ]);
    freezeNow(NOW);
    const router = renderNewPage();

    const today = await screen.findByRole('region', { name: 'Hoje' });
    const items = within(today).getAllByRole('listitem');
    expect(items).toHaveLength(2);

    const cap2Row = items[0]!;
    expect(within(cap2Row).getByRole('link', { name: 'Observatório' })).toHaveAttribute(
      'href',
      workPath(observatorio.work.id),
    );
    expect(within(cap2Row).getByRole('link', { name: 'Ler Observatório, Cap. 2' })).toHaveAttribute(
      'href',
      readerPath(observatorio.files[1]!.id),
    );

    fireEvent.click(within(cap2Row).getByRole('button', { name: 'Mais opções de Observatório' }));
    const menu = await screen.findByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Abrir obra', 'Detalhes do arquivo']);

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Detalhes do arquivo' }));
    const details = await screen.findByRole('dialog', { name: 'Detalhes do arquivo' });
    expect(within(details).getByText('observatorio-2.cbz')).toBeInTheDocument();
    expect(within(details).queryByText('observatorio-1.cbz')).not.toBeInTheDocument();
    expect(within(details).queryByRole('tab')).not.toBeInTheDocument();

    fireEvent.click(within(details).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Detalhes do arquivo' })).not.toBeInTheDocument();
    });

    // The same menu on the other row shows its own file only.
    fireEvent.click(within(items[1]!).getByRole('button', { name: 'Mais opções de Observatório' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Detalhes do arquivo' }));
    const otherDetails = await screen.findByRole('dialog', { name: 'Detalhes do arquivo' });
    expect(within(otherDetails).getByText('observatorio-1.cbz')).toBeInTheDocument();
    expect(within(otherDetails).queryByText('observatorio-2.cbz')).not.toBeInTheDocument();
    fireEvent.click(within(otherDetails).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Detalhes do arquivo' })).not.toBeInTheDocument();
    });

    fireEvent.click(within(cap2Row).getByRole('button', { name: 'Mais opções de Observatório' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Abrir obra' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(workPath(observatorio.work.id));
    });
  });

  it('opens the row menu as a sheet on mobile with cover, title and author', async () => {
    await seedWork(
      'Alvorada',
      'book',
      [{ label: 'Alvorada', fileName: 'alvorada.epub', importedAt: new Date(2026, 3, 20, 17, 30) }],
      { authors: ['Ana Prado', 'Beto Lima'] },
    );
    freezeNow(NOW);
    mockSheetViewport();
    renderNewPage();

    const today = await screen.findByRole('region', { name: 'Hoje' });
    const trigger = within(today).getByRole('button', { name: 'Mais opções de Alvorada' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(trigger);

    const sheet = await screen.findByRole('dialog', { name: 'Alvorada' });
    expect(within(sheet).getByText('Ana Prado, Beto Lima')).toBeInTheDocument();
    expect(within(sheet).getByText('A')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Abrir obra' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Detalhes do arquivo' })).toBeInTheDocument();
    expect(within(sheet).queryByRole('menuitem')).not.toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Detalhes do arquivo' }));
    const details = await screen.findByRole('dialog', { name: 'Detalhes do arquivo' });
    expect(within(details).getByText('alvorada.epub')).toBeInTheDocument();
    expect(within(details).queryByRole('tab')).not.toBeInTheDocument();
  });

  it('updates live when a new file is imported without remounting the page, and shows the now-redundant label', async () => {
    const alvorada = await seedWork('Alvorada', 'book', [
      { label: 'Alvorada', importedAt: new Date(2026, 3, 20, 17, 30) },
    ]);
    freezeNow(NOW);
    renderNewPage();

    const firstLink = await screen.findByRole('link', { name: 'Alvorada' });
    const heading = screen.getByRole('heading', { level: 1, name: 'Novos' });
    expect(within(rowOf(firstLink)).getAllByText('Alvorada')).toHaveLength(1);
    expect(screen.queryByText('Cap. 2')).not.toBeInTheDocument();

    await act(async () => {
      await workFileRepo.create(
        workFileInput(alvorada.work.id, {
          fileName: 'alvorada-cap-2.epub',
          format: 'epub',
          originalFormat: 'epub',
          label: 'Cap. 2',
          sortIndex: 2,
          importedAt: new Date(2026, 3, 20, 17, 45).toISOString(),
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: 'Alvorada' })).toHaveLength(2);
    });
    const links = screen.getAllByRole('link', { name: 'Alvorada' });
    const newRow = rowOf(links[0]!);
    expect(within(newRow).getByText('Cap. 2')).toBeInTheDocument();
    expect(within(newRow).getByText('Há 15 min')).toBeInTheDocument();
    expect(within(newRow).getByText('Importado há 15 min')).toBeInTheDocument();
    expect(within(newRow).queryByText(/obra nova/i)).not.toBeInTheDocument();

    // With two files in the snapshot, the first file's label is no longer redundant.
    const oldRow = rowOf(links[1]!);
    expect(within(oldRow).getAllByText('Alvorada')).toHaveLength(2);
    expect(within(oldRow).getByText(', obra nova')).toBeInTheDocument();
    expect(within(oldRow).getByText('Obra nova')).toBeInTheDocument();
    expect(within(oldRow).getByText('Importado há 30 min')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Novos' })).toBe(heading);
  });

  it('keeps day headings and times right around midnight', async () => {
    await seedWork(
      'Ontem à Noite',
      'book',
      [{ label: 'Ontem à Noite', importedAt: new Date(2026, 2, 10, 23, 55) }],
      { authors: [] },
    );
    await seedWork('Hoje Cedo', 'book', [
      { label: 'Hoje Cedo', importedAt: new Date(2026, 2, 11, 0, 4, 30) },
    ]);
    freezeNow(new Date(2026, 2, 11, 0, 5));
    renderNewPage();

    const today = await screen.findByRole('region', { name: 'Hoje' });
    const todayRow = within(today).getAllByRole('listitem')[0]!;
    expect(within(todayRow).getByText('Hoje Cedo')).toBeInTheDocument();
    expect(within(todayRow).getByText('Agora')).toBeInTheDocument();
    expect(within(todayRow).getAllByText('Obra nova')).toHaveLength(2);
    expect(within(todayRow).getByText('Importado agora')).toBeInTheDocument();

    const yesterday = screen.getByRole('region', { name: 'Ontem' });
    const yesterdayRow = within(yesterday).getAllByRole('listitem')[0]!;
    expect(within(yesterdayRow).getByText('Ontem à Noite')).toBeInTheDocument();
    expect(within(yesterdayRow).getAllByText('23:55')).toHaveLength(2);
    expect(within(yesterdayRow).getAllByText('Obra nova')).toHaveLength(2);
  });

  it('shows "obra nova" only for the first file even when a work has more than 200 files', () => {
    vi.mocked(useNewFilesSnapshot).mockReturnValue(buildCappedSnapshotWithHiddenFirst());
    freezeNow(NOW);
    renderNewPage();

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(ACTIVITY_LIMIT);

    const singleRow = items.find(
      (item) => within(item).queryByRole('link', { name: 'Obra Única' }) !== null,
    );
    expect(singleRow).toBeDefined();
    expect(within(singleRow!).getByText(', obra nova')).toBeInTheDocument();
    expect(within(singleRow!).getByText('Obra nova')).toBeInTheDocument();
    expect(within(singleRow!).getByText('Importado há 30 min')).toBeInTheDocument();

    const longRows = items.filter((item) => item !== singleRow);
    expect(longRows).toHaveLength(ACTIVITY_LIMIT - 1);
    for (const row of longRows) {
      expect(within(row).queryByText(/obra nova/i)).not.toBeInTheDocument();
    }
  });

  it('shows the cap footer when the snapshot hits ACTIVITY_LIMIT', () => {
    vi.mocked(useNewFilesSnapshot).mockReturnValue(buildSnapshot(ACTIVITY_LIMIT));
    freezeNow(NOW);
    renderNewPage();

    expect(screen.getByText('Mostrando os 200 mais recentes.')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(ACTIVITY_LIMIT);
  });

  it('does not show the cap footer below ACTIVITY_LIMIT', () => {
    vi.mocked(useNewFilesSnapshot).mockReturnValue(buildSnapshot(ACTIVITY_LIMIT - 1));
    freezeNow(NOW);
    renderNewPage();

    expect(screen.getAllByRole('listitem')).toHaveLength(ACTIVITY_LIMIT - 1);
    expect(screen.queryByText('Mostrando os 200 mais recentes.')).not.toBeInTheDocument();
  });

  it('renders Obra nova and the imported time as separate wrap parts without a literal middot', async () => {
    await seedWork('Crônicas da Neblina', 'manga', [
      { label: 'Cap. 1', importedAt: new Date(2026, 3, 20, 17, 1) },
    ]);
    freezeNow(NOW);
    mockSheetViewport();
    renderNewPage();

    const row = rowOf(await screen.findByRole('link', { name: 'Crônicas da Neblina' }));
    const mobileNew = within(row).getByText('Obra nova');
    const mobileTime = within(row).getByText('Importado há 59 min');
    expect(mobileNew).not.toBe(mobileTime);
    expect(mobileNew.closest('span')?.parentElement).not.toBe(
      mobileTime.closest('span')?.parentElement,
    );
    expect(row.textContent).not.toContain('·');
  });
});

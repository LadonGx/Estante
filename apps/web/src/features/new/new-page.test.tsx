import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import { ROUTES, workPath } from '../../app/routes';
import { mockViewport, renderApp } from '../../app/test-utils';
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
import { ToastProvider } from '../../ui';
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
): Promise<SeededWork> {
  const defaultFormat: FileFormat = kind === 'book' ? 'epub' : kind === 'document' ? 'pdf' : 'cbz';
  const work = await workRepo.create(
    workInput({ title, sortTitle: toSortTitle(title), kind, coverKey: null }),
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

beforeEach(async () => {
  vi.useRealTimers();
  hashCounter = 1;
  window.localStorage.clear();
  await resetDbForTests();
  await initAppSettings();
  setFileStore(new MemoryFileStore());
  mockViewport(true);

  const real = realHooks.useNewFilesSnapshot;
  if (real !== null) {
    vi.mocked(useNewFilesSnapshot).mockReset();
    vi.mocked(useNewFilesSnapshot).mockImplementation(real);
  }
});

afterEach(() => {
  vi.useRealTimers();
  setFileStore(null);
  vi.unstubAllGlobals();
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

  it('lists files by importedAt desc with stable same-second ties, day groups and label rules', async () => {
    const fixture = await seedNewFixture();
    freezeNow(NOW);
    renderNewPage();

    const today = await screen.findByRole('region', { name: 'Hoje' });
    const todayItems = within(today).getAllByRole('listitem');
    const todayLinks = todayItems.map((item) => within(item).getByRole('link'));

    // Alvorada 17:30, then the 14:59:59 batch ordered by work.sortTitle (Bruma, Zéfiro) and
    // compareWorkFiles (Cap. 1 before Cap. 2, despite creation order).
    expect(todayLinks.map((link) => link.getAttribute('href'))).toEqual([
      workPath(fixture.alvorada.work.id),
      workPath(fixture.bruma.work.id),
      workPath(fixture.zefiro.work.id),
      workPath(fixture.zefiro.work.id),
    ]);

    // Single file with label equal to the title: label omitted.
    expect(within(todayLinks[0]!).getAllByText('Alvorada')).toHaveLength(1);
    expect(within(todayLinks[0]!).getByText('há 30 min')).toBeInTheDocument();

    expect(within(todayLinks[1]!).getAllByText('Bruma')).toHaveLength(1);
    expect(within(todayLinks[1]!).getByText('há 3 h')).toBeInTheDocument();

    expect(within(todayLinks[2]!).getByText('Zéfiro')).toBeInTheDocument();
    expect(within(todayLinks[2]!).getByText('Cap. 1')).toBeInTheDocument();
    expect(within(todayLinks[2]!).getByText('há 3 h')).toBeInTheDocument();

    expect(within(todayLinks[3]!).getByText('Zéfiro')).toBeInTheDocument();
    expect(within(todayLinks[3]!).getByText('Cap. 2')).toBeInTheDocument();
    expect(within(todayLinks[3]!).getByText('há 3 h')).toBeInTheDocument();

    // Yesterday: single file whose label differs from the title keeps the label.
    const yesterday = screen.getByRole('region', { name: 'Ontem' });
    const yesterdayItems = within(yesterday).getAllByRole('listitem');
    expect(yesterdayItems).toHaveLength(1);
    const manualLink = within(yesterdayItems[0]!).getByRole('link');
    expect(manualLink).toHaveAttribute('href', workPath(fixture.manual.work.id));
    expect(within(manualLink).getByText('Manual de Campo')).toBeInTheDocument();
    expect(within(manualLink).getByText('Parte 1')).toBeInTheDocument();
    expect(within(manualLink).getByText('ontem')).toBeInTheDocument();

    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Hoje', 'Ontem']);
    expect(screen.queryByText(/\.(cbz|epub|pdf)/i)).not.toBeInTheDocument();
  });

  it('updates live when a new file is imported without remounting the page, and shows the now-redundant label', async () => {
    const alvorada = await seedWork('Alvorada', 'book', [
      { label: 'Alvorada', importedAt: new Date(2026, 3, 20, 17, 30) },
    ]);
    freezeNow(NOW);
    renderNewPage();

    const firstLink = await screen.findByRole('link', { name: /Alvorada/ });
    const heading = screen.getByRole('heading', { level: 1, name: 'Novos' });
    expect(within(firstLink).getAllByText('Alvorada')).toHaveLength(1);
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
      expect(screen.getAllByRole('link', { name: /Alvorada/ })).toHaveLength(2);
    });
    const links = screen.getAllByRole('link', { name: /Alvorada/ });
    expect(within(links[0]!).getByText('Cap. 2')).toBeInTheDocument();
    expect(within(links[0]!).getByText('há 15 min')).toBeInTheDocument();
    // With two files in the snapshot, the first file's label is no longer redundant.
    expect(within(links[1]!).getAllByText('Alvorada')).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 1, name: 'Novos' })).toBe(heading);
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
});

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
import { ROUTES } from '../../app/routes';
import { mockViewport, renderApp } from '../../app/test-utils';
import { initAppSettings } from '../../data/app-settings-init';
import { resetDbForTests } from '../../data/db';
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

beforeEach(async () => {
  vi.useRealTimers();
  hashCounter = 1;
  window.localStorage.clear();
  await resetDbForTests();
  await initAppSettings();
  setFileStore(new MemoryFileStore());
  mockViewport(true);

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
});

describe('HistoryPage (/historico)', () => {
  it('keeps the heading while loading: no empty state, no list, no skeleton at 100 ms', () => {
    vi.mocked(useHistorySnapshot).mockReturnValue(undefined);
    vi.useFakeTimers();
    renderHistoryPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Histórico' })).toBeInTheDocument();
    expect(screen.queryByText('Nenhuma leitura recente')).not.toBeInTheDocument();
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
    expect(await screen.findByText('Nenhuma leitura recente')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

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
    expect(todayItems.map((item) => within(item).getByRole('link').getAttribute('href'))).toEqual([
      `/ler/${fixture.percentWork.files[0]!.id}`,
      `/ler/${fixture.inProgressWork.files[1]!.id}`,
      `/ler/${fixture.nextWork.files[1]!.id}`,
      `/ler/${fixture.singleFinished.files[0]!.id}`,
    ]);
    expect(within(todayItems[0]!).getByText('Estrela do Sul')).toBeInTheDocument();
    expect(within(todayItems[3]!).getAllByText('Cartas de Inverno')).toHaveLength(2);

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

  it('in-progress rows link to the same file and show Pág. X / Y or NN% with a thin progress bar and relative time', async () => {
    const fixture = await seedHistoryFixture();
    const pdfWork = await seedWork('Manual de Campo', 'document', [{ label: 'Parte 1' }]);
    await recordAt(new Date(2026, 2, 10, 14, 0), pdfWork.files[0]!.id, {
      locator: { type: 'pdf', pageNumber: 3, total: 10 },
      fraction: 0.3,
    });

    freezeNow(NOW);
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    const cbzLink = screen.getByRole('link', { name: /Crônicas da Neblina/ });
    expect(cbzLink).toHaveAttribute('href', `/ler/${fixture.inProgressWork.files[1]!.id}`);
    expect(within(cbzLink).getByText('Cap. 2')).toBeInTheDocument();
    expect(within(cbzLink).getByText('Pág. 4 / 24')).toBeInTheDocument();
    expect(
      within(cbzLink).getByRole('progressbar', { name: 'Progresso de Cap. 2' }),
    ).toHaveAttribute('aria-valuenow', '17');
    expect(within(cbzLink).getByText('há 2 h')).toBeInTheDocument();
    expect(within(cbzLink).queryByText(/Próximo:|Ler novamente/)).not.toBeInTheDocument();

    const pdfLink = screen.getByRole('link', { name: /Manual de Campo/ });
    expect(pdfLink).toHaveAttribute('href', `/ler/${pdfWork.files[0]!.id}`);
    expect(within(pdfLink).getByText('Pág. 3 / 10')).toBeInTheDocument();
    expect(
      within(pdfLink).getByRole('progressbar', { name: 'Progresso de Parte 1' }),
    ).toHaveAttribute('aria-valuenow', '30');
    expect(within(pdfLink).getByText('há 1 h')).toBeInTheDocument();

    const percentLink = screen.getByRole('link', { name: /Estrela do Sul/ });
    expect(percentLink).toHaveAttribute('href', `/ler/${fixture.percentWork.files[0]!.id}`);
    expect(within(percentLink).getByText('50%')).toBeInTheDocument();
    expect(
      within(percentLink).getByRole('progressbar', { name: 'Progresso de Livro Único' }),
    ).toHaveAttribute('aria-valuenow', '50');
    expect(within(percentLink).getByText('há 30 min')).toBeInTheDocument();
  });

  it('shows Próximo: <label> for a finished last file with unread files and links to the next unread file', async () => {
    const fixture = await seedHistoryFixture();
    freezeNow(NOW);
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    const link = screen.getByRole('link', { name: /Guardiões da Aurora/ });
    expect(link).toHaveAttribute('href', `/ler/${fixture.nextWork.files[1]!.id}`);
    expect(within(link).getByText('Cap. 1')).toBeInTheDocument();
    expect(within(link).getByText('Próximo: Cap. 2')).toBeInTheDocument();
    expect(within(link).getByRole('img', { name: 'Lido' })).toBeInTheDocument();
    expect(within(link).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(within(link).getByText('há 4 h')).toBeInTheDocument();
  });

  it('shows Ler novamente and links to the first file when every file is finished', async () => {
    const fixture = await seedHistoryFixture();
    freezeNow(NOW);
    renderHistoryPage();
    const yesterday = await screen.findByRole('region', { name: 'Ontem' });

    const link = within(yesterday).getByRole('link', { name: /O Diário do Farol/ });
    expect(link).toHaveAttribute('href', `/ler/${fixture.rereadWork.files[0]!.id}`);
    expect(within(link).getByText('Parte 2')).toBeInTheDocument();
    expect(within(link).getByText('Ler novamente')).toBeInTheDocument();
    expect(within(link).getByRole('img', { name: 'Lido' })).toBeInTheDocument();
    expect(within(link).getByText('ontem')).toBeInTheDocument();
  });

  it('shows no destination line for a single finished file and links to itself', async () => {
    const fixture = await seedHistoryFixture();
    freezeNow(NOW);
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    const link = screen.getByRole('link', { name: /Cartas de Inverno/ });
    expect(link).toHaveAttribute('href', `/ler/${fixture.singleFinished.files[0]!.id}`);
    expect(within(link).getAllByText('Cartas de Inverno')).toHaveLength(2);
    expect(within(link).getByRole('img', { name: 'Lido' })).toBeInTheDocument();
    expect(within(link).queryByText(/Próximo:|Ler novamente/)).not.toBeInTheDocument();
    expect(within(link).getByText('há 6 h')).toBeInTheDocument();
  });

  it('removes a row at once without a confirmation dialog, shows the toast, keeps Progress and focuses the next row', async () => {
    const { second } = await seedThreeSimpleWorks();
    const progressBefore = await progressRepo.list();
    const secondProgressBefore = await progressRepo.listByWork(second.work.id);

    freezeNow(NOW);
    renderHistoryPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoje' });

    fireEvent.click(screen.getByRole('button', { name: 'Remover Segunda Obra do histórico' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Segunda Obra/ })).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Removido do histórico')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // The row that took its place receives focus; focus never falls back to <body>.
    const nextLink = screen.getByRole('link', { name: /Terceira Obra/ });
    await waitFor(() => {
      expect(nextLink).toHaveFocus();
    });
    expect(screen.getByRole('link', { name: /Primeira Obra/ })).toBeInTheDocument();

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

    fireEvent.click(screen.getByRole('button', { name: 'Remover Segunda Obra do histórico' }));
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Segunda Obra/ })).not.toBeInTheDocument();
    });
    const firstLink = screen.getByRole('link', { name: /Primeira Obra/ });
    await waitFor(() => {
      expect(firstLink).toHaveFocus();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Remover Primeira Obra do histórico' }));
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Primeira Obra/ })).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Nenhuma leitura recente')).toBeInTheDocument();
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

      const button = screen.getByRole('button', { name: 'Remover Segunda Obra do histórico' });
      fireEvent.click(button);
      // The write has committed, but the live query has not re-rendered the list yet.
      await spy.mock.results[0]!.value;
      fireEvent.click(button);

      await waitFor(() => {
        expect(screen.queryByRole('link', { name: /Segunda Obra/ })).not.toBeInTheDocument();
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
    expect(screen.getByText('há 9 min')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(screen.getByRole('heading', { level: 2, name: 'Ontem' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: 'Hoje' })).not.toBeInTheDocument();
    expect(screen.getByText('ontem')).toBeInTheDocument();
  });

  it('keeps the row, shows the failure toast, and retries hiding successfully', async () => {
    const { second } = await seedThreeSimpleWorks();
    const spy = vi.spyOn(workRepo, 'hideFromHistory').mockRejectedValueOnce(new Error('tx failed'));

    try {
      freezeNow(NOW);
      renderHistoryPage();
      await screen.findByRole('heading', { level: 2, name: 'Hoje' });

      const button = screen.getByRole('button', { name: 'Remover Segunda Obra do histórico' });
      button.focus();
      fireEvent.click(button);

      expect(await screen.findByText('Não deu para remover do histórico')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Segunda Obra/ })).toBeInTheDocument();
      expect(screen.queryByText('Removido do histórico')).not.toBeInTheDocument();
      expect(button).toHaveFocus();

      fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

      await waitFor(() => {
        expect(screen.queryByRole('link', { name: /Segunda Obra/ })).not.toBeInTheDocument();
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

      fireEvent.click(screen.getByRole('button', { name: 'Remover Segunda Obra do histórico' }));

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

    fireEvent.click(screen.getByRole('button', { name: 'Remover Segunda Obra do histórico' }));
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Segunda Obra/ })).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Removido do histórico')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Segunda Obra/ })).toBeInTheDocument();
    });
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
      linksBefore,
    );
    expect((await workRepo.get(second.work.id))?.hiddenFromHistoryAt).toBeNull();
    expect(screen.queryByText('Removido do histórico')).not.toBeInTheDocument();

    // Removing the restored row again still works and moves focus to the next row.
    fireEvent.click(screen.getByRole('button', { name: 'Remover Segunda Obra do histórico' }));
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Segunda Obra/ })).not.toBeInTheDocument();
    });
    const nextLink = screen.getByRole('link', { name: /Terceira Obra/ });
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

      fireEvent.click(screen.getByRole('button', { name: 'Remover Segunda Obra do histórico' }));
      await waitFor(() => {
        expect(screen.queryByRole('link', { name: /Segunda Obra/ })).not.toBeInTheDocument();
      });
      await screen.findByText('Removido do histórico');
      fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));

      expect(await screen.findByText('Não deu para desfazer')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Segunda Obra/ })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

      await waitFor(() => {
        expect(screen.getByRole('link', { name: /Segunda Obra/ })).toBeInTheDocument();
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

      fireEvent.click(screen.getByRole('button', { name: 'Remover Segunda Obra do histórico' }));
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

    fireEvent.click(screen.getByRole('button', { name: 'Remover Segunda Obra do histórico' }));
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Segunda Obra/ })).not.toBeInTheDocument();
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

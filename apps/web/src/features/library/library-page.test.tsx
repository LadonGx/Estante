import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  categorySchema,
  newId,
  toSortTitle,
  type FileFormat,
  type Work,
  type WorkFile,
  type WorkKind,
  defaultWorkFields,
} from '@estante/shared';
import { mockViewport, renderApp } from '../../app/test-utils';
import { SHEET_QUERY } from '../../app/use-media-query';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { initAppSettings } from '../../data/app-settings-init';
import { db, resetDbForTests } from '../../data/db';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import {
  appSettingsRepo,
  categoryRepo,
  progressRepo,
  workCategoryRepo,
  workFileRepo,
  workRepo,
} from '../../data/repos';
import { readLibrarySkeletonHint } from './skeleton-hint';

let hashCounter = 1;

function nextHash(): string {
  const hex = hashCounter.toString(16).padStart(64, '0');
  hashCounter += 1;
  return hex;
}

interface SeedWorkInput {
  title: string;
  kind?: WorkKind;
  year?: number | null;
  fileLabels?: string[];
}

async function seedWork({
  title,
  kind = 'manga',
  year = null,
  fileLabels = [title],
}: SeedWorkInput): Promise<{ work: Work; files: WorkFile[] }> {
  const format: FileFormat = kind === 'book' ? 'epub' : kind === 'document' ? 'pdf' : 'cbz';
  const work = await workRepo.create({
    title,
    sortTitle: toSortTitle(title),
    seriesKey: fileLabels.length > 1 ? toSortTitle(title) : null,
    kind,
    authors: [],
    description: null,
    genres: [],
    year,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
  });

  const files: WorkFile[] = [];
  for (let i = 0; i < fileLabels.length; i += 1) {
    const label = fileLabels[i] ?? `Cap. ${i + 1}`;
    const hash = nextHash();
    const file = await workFileRepo.create({
      workId: work.id,
      fileName: `${toSortTitle(title).replace(/\s+/g, '-')}-${i + 1}.${format}`,
      format,
      originalFormat: format,
      sizeBytes: 512,
      sourceSha256: hash,
      sha256: hash,
      storageKey: `files/${work.id}-${i}.${format}`,
      coverKey: null,
      label,
      title: null,
      number: fileLabels.length > 1 ? i + 1 : null,
      volume: null,
      sortIndex: i + 1,
      pageCount: format === 'epub' ? null : 20,
      importedAt: new Date(2026, 0, 1 + i).toISOString(),
    });
    files.push(file);
  }

  return { work, files };
}

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(async () => {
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
});

afterEach(() => {
  // Before `close` is taken back: a modal still open calls it while unmounting.
  cleanup();
  setFileStore(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

describe('LibraryPage (/)', () => {
  it('shows the empty library with its own h1 and file button, without pills or toolbar', async () => {
    const router = await renderApp('/');

    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
    expect(await screen.findByText('Sua estante está vazia')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Densidade' })).not.toBeInTheDocument();

    // The button opens the file picker here: no navigation.
    fireEvent.click(screen.getByRole('button', { name: 'Escolher arquivos' }));
    expect(router.state.location.pathname).toBe('/');
  });

  it('shows newly created works live without reload', async () => {
    await renderApp('/');
    expect(await screen.findByText('Sua estante está vazia')).toBeInTheDocument();

    await act(async () => {
      await seedWork({ title: 'Crônicas do Vento', kind: 'manga' });
    });

    expect(await screen.findByRole('link', { name: 'Crônicas do Vento' })).toBeInTheDocument();
    expect(screen.queryByText('Sua estante está vazia')).not.toBeInTheDocument();
  });

  it('filters works by each fixed tab and category tab', async () => {
    const manga = await seedWork({
      title: 'Espada do Norte',
      kind: 'manga',
      fileLabels: ['Cap. 1', 'Cap. 2'],
    });
    const comic = await seedWork({ title: 'Patrulha Solar', kind: 'comic', year: 2023 });
    const book = await seedWork({ title: 'Cartas de Inverno', kind: 'book' });
    const doc = await seedWork({ title: 'Manual de Campo', kind: 'document' });

    await progressRepo.recordReadingSession({
      workFileId: manga.files[0]!.id,
      locator: { type: 'cbz', pageIndex: 4, total: 20 },
      fraction: 0.25,
      reachedEnd: false,
    });
    await progressRepo.markRead([book.files[0]!.id]);

    const favorites = await categoryRepo.create('Favoritos');
    await workCategoryRepo.setCategoriesForWork(comic.work.id, [favorites.id]);

    const router = await renderApp('/');
    const initialPanel = await screen.findByRole('tabpanel');
    expect(within(initialPanel).getByRole('link', { name: 'Espada do Norte' })).toBeInTheDocument();

    // Lendo
    fireEvent.click(screen.getByRole('tab', { name: 'Lendo' }));
    expect(router.state.location.search).toBe('?aba=lendo');
    expect(router.state.historyAction).toBe('PUSH');
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByRole('link', { name: 'Espada do Norte' })).toBeInTheDocument();
    expect(within(panel).queryByRole('link', { name: 'Patrulha Solar' })).not.toBeInTheDocument();

    // Mangás
    fireEvent.click(screen.getByRole('tab', { name: 'Mangás' }));
    expect(router.state.location.search).toBe('?aba=manga');
    expect(
      within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Espada do Norte' }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('tabpanel')).queryByRole('link', { name: 'Patrulha Solar' }),
    ).not.toBeInTheDocument();

    // HQs
    fireEvent.click(screen.getByRole('tab', { name: 'HQs' }));
    expect(router.state.location.search).toBe('?aba=comic');
    expect(
      within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Patrulha Solar' }),
    ).toBeInTheDocument();

    // Livros
    fireEvent.click(screen.getByRole('tab', { name: 'Livros' }));
    expect(router.state.location.search).toBe('?aba=book');
    expect(
      within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Cartas de Inverno' }),
    ).toBeInTheDocument();

    // Documentos
    fireEvent.click(screen.getByRole('tab', { name: 'Documentos' }));
    expect(router.state.location.search).toBe('?aba=document');
    expect(
      within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Manual de Campo' }),
    ).toBeInTheDocument();

    // Concluídos
    fireEvent.click(screen.getByRole('tab', { name: 'Concluídos' }));
    expect(router.state.location.search).toBe('?aba=concluidos');
    expect(
      within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Cartas de Inverno' }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('tabpanel')).queryByRole('link', { name: doc.work.title }),
    ).not.toBeInTheDocument();

    // Custom category
    fireEvent.click(screen.getByRole('tab', { name: 'Favoritos' }));
    expect(router.state.location.search).toBe(`?aba=${favorites.id}`);
    expect(
      within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Patrulha Solar' }),
    ).toBeInTheDocument();

    // Todos removes `aba`
    fireEvent.click(screen.getByRole('tab', { name: 'Todos' }));
    expect(router.state.location.search).toBe('');
  });

  it('selects Mangás on /?aba=manga', async () => {
    await seedWork({ title: 'Aventura Leste', kind: 'manga' });

    await renderApp('/?aba=manga');
    expect(await screen.findByRole('tab', { name: 'Mangás', selected: true })).toBeInTheDocument();
  });

  it('falls back to Todos and strips unknown aba via replace', async () => {
    await seedWork({ title: 'Obra Qualquer', kind: 'book' });

    const router = await renderApp('/?aba=invalido&q=obra');
    await waitFor(() => {
      expect(router.state.location.search).toBe('?q=obra');
    });
    expect(router.state.historyAction).toBe('REPLACE');
    expect(screen.getByRole('tab', { name: 'Todos', selected: true })).toBeInTheDocument();
  });

  it('preserves q when switching tabs, hides continue-reading while q is set, and clears q with Limpar busca', async () => {
    const series = await seedWork({
      title: 'Guardiões da Aurora',
      kind: 'manga',
      fileLabels: ['Cap. 1', 'Cap. 2'],
    });
    await progressRepo.recordReadingSession({
      workFileId: series.files[0]!.id,
      locator: { type: 'cbz', pageIndex: 3, total: 20 },
      fraction: 0.2,
      reachedEnd: false,
    });

    const router = await renderApp('/?q=inexistente');

    expect(await screen.findByText('Nada com “inexistente”')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Escolher arquivos' })).not.toBeInTheDocument();
    // Continue-reading strip is hidden while q is set.
    expect(screen.queryByRole('heading', { name: 'Continuar lendo' })).not.toBeInTheDocument();

    // Switching tabs keeps q.
    fireEvent.click(screen.getByRole('tab', { name: 'Mangás' }));
    expect(router.state.location.search).toBe('?q=inexistente&aba=manga');

    // Clearing search removes q and keeps aba, bringing back the strip and work.
    fireEvent.click(screen.getByRole('button', { name: 'Limpar busca' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?aba=manga');
    });
    expect(await screen.findByRole('heading', { name: 'Continuar lendo' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Guardiões da Aurora' }),
    ).toBeInTheDocument();

    // An empty fixed pill says so, with a way out and without the category hint.
    fireEvent.click(screen.getByRole('tab', { name: 'Documentos' }));
    expect(screen.getByText('Nada em Documentos')).toBeInTheDocument();
    expect(screen.queryByText('Adicione obras pelo menu de cada capa.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Limpar busca' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver todas as obras' }));
    expect(router.state.location.search).toBe('');
  });

  it('links card to /obra/:id, play button to /ler/:fileId, and never shows unread badge on single-file works', async () => {
    const single = await seedWork({
      title: 'Livro Único',
      kind: 'book',
      year: 2021,
      fileLabels: ['Livro Único'],
    });
    const series = await seedWork({
      title: 'Série Longa',
      kind: 'manga',
      fileLabels: ['Cap. 1', 'Cap. 2', 'Cap. 3', 'Cap. 4'],
    });

    await progressRepo.recordReadingSession({
      workFileId: single.files[0]!.id,
      locator: { type: 'epub', cfi: 'epubcfi(/6/2)', fraction: 0.4 },
      fraction: 0.4,
      reachedEnd: false,
    });
    await progressRepo.recordReadingSession({
      workFileId: series.files[1]!.id,
      locator: { type: 'cbz', pageIndex: 19, total: 20 },
      fraction: 1,
      reachedEnd: true,
    });
    // Manually marking cap. 3 as read keeps the series in "Continuar lendo" pointing to Cap. 4.
    await progressRepo.markRead([series.files[2]!.id]);

    await renderApp('/');

    const panel = await screen.findByRole('tabpanel');
    const singleLink = within(panel).getByRole('link', { name: 'Livro Único' });
    expect(singleLink).toHaveAttribute('href', `/obra/${single.work.id}`);

    const singleCard = singleLink.closest('article')!;
    // The comfortable cover carries the unread count and nothing else.
    expect(within(singleCard).queryByTestId('unread-badge')).not.toBeInTheDocument();
    expect(within(singleCard).queryByText('2021')).not.toBeInTheDocument();
    expect(within(singleCard).queryByRole('progressbar')).not.toBeInTheDocument();

    const seriesLink = within(panel).getByRole('link', { name: 'Série Longa' });
    expect(seriesLink).toHaveAttribute('href', `/obra/${series.work.id}`);
    const seriesCard = seriesLink.closest('article')!;
    // Cap. 1 and Cap. 4 are unread (Cap. 2 & Cap. 3 completed) → unreadCount = 2.
    expect(within(seriesCard).getByRole('img', { name: '2 não lidos' })).toHaveTextContent('2');

    // Continue-reading strip play buttons point to the current file of each in-progress work.
    const strip = screen.getByRole('region', { name: 'Continuar lendo' });
    expect(within(strip).getByRole('link', { name: 'Continuar Série Longa' })).toHaveAttribute(
      'href',
      `/ler/${series.files[3]!.id}`,
    );
    expect(within(strip).getByRole('link', { name: 'Continuar Livro Único' })).toHaveAttribute(
      'href',
      `/ler/${single.files[0]!.id}`,
    );
  });

  it('lists the four menu items, toggles progress and confirms the removal', async () => {
    const single = await seedWork({
      title: 'Conto Curto',
      kind: 'book',
      fileLabels: ['Conto Curto'],
    });
    await seedWork({
      title: 'Saga Tripla',
      kind: 'manga',
      fileLabels: ['Cap. 1', 'Cap. 2', 'Cap. 3'],
    });

    await renderApp('/');

    const panel = await screen.findByRole('tabpanel');

    // "Marcar como lida" -> after clicking, becomes "Marcar como não lida".
    const singleCard = within(panel).getByRole('link', { name: 'Conto Curto' }).closest('article')!;
    const singleMenuButton = within(singleCard).getByRole('button', {
      name: 'Mais opções de Conto Curto',
    });
    expect(singleCard.querySelector('a')?.contains(singleMenuButton)).toBe(false);

    fireEvent.click(singleMenuButton);
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Marcar como lida',
      'Categorias',
      'Detalhes do arquivo',
      'Remover da biblioteca',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Marcar como lida' }));

    await waitFor(async () => {
      expect((await progressRepo.getByWorkFileId(single.files[0]!.id))?.completed).toBe(true);
    });
    fireEvent.click(singleMenuButton);
    const markUnreadItem = await screen.findByRole('menuitem', { name: 'Marcar como não lida' });
    expect(markUnreadItem).toBeInTheDocument();
    fireEvent.keyDown(markUnreadItem, { key: 'Escape' });

    // A series: marking it read hides the unread badge.
    const seriesCard = within(panel).getByRole('link', { name: 'Saga Tripla' }).closest('article')!;
    expect(within(seriesCard).getByTestId('unread-badge')).toHaveTextContent('3');
    const seriesMenuButton = within(seriesCard).getByRole('button', {
      name: 'Mais opções de Saga Tripla',
    });
    fireEvent.click(seriesMenuButton);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Marcar como lida' }));

    await waitFor(() => {
      expect(within(seriesCard).queryByTestId('unread-badge')).not.toBeInTheDocument();
    });

    fireEvent.click(seriesMenuButton);
    expect(
      await screen.findByRole('menuitem', { name: 'Marcar como não lida' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remover da biblioteca' }));

    const dialog = screen.getByRole('dialog', { name: 'Remover Saga Tripla?' });
    expect(
      within(dialog).getByText(
        'Os 3 capítulos (1,5 KB) serão apagados deste aparelho. Não dá para desfazer.',
      ),
    ).toBeInTheDocument();

    // Cancelling gives the focus back to the ⋮.
    seriesMenuButton.blur();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(seriesMenuButton).toHaveFocus();

    fireEvent.click(seriesMenuButton);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remover da biblioteca' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));

    await waitFor(() => {
      expect(within(panel).queryByRole('link', { name: 'Saga Tripla' })).not.toBeInTheDocument();
    });
  });

  it('persists density and sort changes to AppSettings and switches to list rows', async () => {
    await seedWork({ title: 'Zéfiro', kind: 'manga', fileLabels: ['Cap. 1', 'Cap. 2'] });
    await seedWork({ title: 'Alvorada', kind: 'book', fileLabels: ['Alvorada'] });

    await renderApp('/');
    await screen.findByRole('link', { name: 'Alvorada' });

    fireEvent.click(screen.getByRole('button', { name: 'Lista' }));
    await waitFor(async () => {
      const saved = await appSettingsRepo.get();
      expect(saved?.gridDensity).toBe('list');
    });
    // The database changes before the screen hears of it.
    expect(await screen.findByText('2 arquivos')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Ordenar'), { target: { value: 'added' } });
    await waitFor(async () => {
      const saved = await appSettingsRepo.get();
      expect(saved?.librarySort).toBe('added');
    });
  });

  it('falls back to Todos when the currently active category is deleted', async () => {
    const work = await seedWork({ title: 'Diário Estelar', kind: 'comic' });
    const cat = await categoryRepo.create('Lidos em viagem');
    await workCategoryRepo.setCategoriesForWork(work.work.id, [cat.id]);

    const router = await renderApp(`/?aba=${cat.id}`);
    expect(
      await screen.findByRole('tab', { name: 'Lidos em viagem', selected: true }),
    ).toBeInTheDocument();

    await act(async () => {
      await categoryRepo.softDelete(cat.id);
    });

    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
    expect(router.state.historyAction).toBe('REPLACE');
    expect(screen.getByRole('tab', { name: 'Todos', selected: true })).toBeInTheDocument();
  });

  it('writes the skeleton hint without letting an active search falsify hasContinue', async () => {
    const series = await seedWork({
      title: 'Crônicas do Mar',
      kind: 'manga',
      fileLabels: ['Cap. 1', 'Cap. 2'],
    });
    await progressRepo.recordReadingSession({
      workFileId: series.files[0]!.id,
      locator: { type: 'cbz', pageIndex: 2, total: 20 },
      fraction: 0.15,
      reachedEnd: false,
    });
    await appSettingsRepo.update({ gridDensity: 'compact' });

    await renderApp('/?q=inexistente');
    expect(await screen.findByText('Nada com “inexistente”')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Continuar lendo' })).not.toBeInTheDocument();

    expect(readLibrarySkeletonHint()).toEqual({
      empty: false,
      hasContinue: true,
      density: 'compact',
    });
  });

  it('shows retryable error toasts for density and sort failures, keeps saved control values, and dismisses stale errors', async () => {
    await seedWork({ title: 'Obra Alfa', kind: 'manga' });
    await renderApp('/');
    await screen.findByRole('link', { name: 'Obra Alfa' });

    // Grid density fails with Dexie-wrapped QuotaExceededError.
    const quotaError = Object.assign(new Error('quota'), {
      inner: new DOMException('full', 'QuotaExceededError'),
    });
    let spy = vi.spyOn(appSettingsRepo, 'update').mockRejectedValueOnce(quotaError);
    fireEvent.click(screen.getByRole('button', { name: 'Compacta' }));

    expect(await screen.findByText(FEEDBACK_LABELS.densityFailed)).toBeInTheDocument();
    expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confortável' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Picking another density that saves dismisses the outdated error toast.
    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Lista' }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.gridDensity).toBe('list'));
    expect(screen.queryByText(FEEDBACK_LABELS.densityFailed)).not.toBeInTheDocument();

    // Sort fails -> select stays at saved value -> Retry saves it.
    const sortSelect = screen.getByLabelText('Ordenar') as HTMLSelectElement;
    spy = vi.spyOn(appSettingsRepo, 'update').mockRejectedValueOnce(new Error('sort fail'));
    fireEvent.change(sortSelect, { target: { value: 'added' } });

    expect(await screen.findByText(FEEDBACK_LABELS.sortFailed)).toBeInTheDocument();
    expect(sortSelect.value).toBe('title');

    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.librarySort).toBe('added'));
    await waitFor(() => expect(sortSelect.value).toBe('added'));
    expect(screen.queryByText(FEEDBACK_LABELS.sortFailed)).not.toBeInTheDocument();
  });

  it('shows undo toast on card mark read/unread, restores exact progress even after navigation, and retries failed mark/undo', async () => {
    const series = await seedWork({
      title: 'Horizonte Azul',
      kind: 'manga',
      fileLabels: ['Cap. 1', 'Cap. 2'],
    });
    await progressRepo.recordReadingSession({
      workFileId: series.files[0]!.id,
      locator: { type: 'cbz', pageIndex: 11, total: 20 },
      fraction: 0.6,
      reachedEnd: false,
    });

    const router = await renderApp('/');
    const panel = await screen.findByRole('tabpanel');
    const card = within(panel).getByRole('link', { name: 'Horizonte Azul' }).closest('article')!;

    // 1. Mark read fails -> error toast with Retry.
    const markSpy = vi
      .spyOn(progressRepo, 'markRead')
      .mockRejectedValueOnce(new Error('mark fail'));
    fireEvent.click(within(card).getByRole('button', { name: 'Mais opções de Horizonte Azul' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Marcar como lida' }));

    expect(await screen.findByText(FEEDBACK_LABELS.markFailed)).toBeInTheDocument();
    expect((await progressRepo.getByWorkFileId(series.files[0]!.id))?.completed).toBe(false);

    // Retry succeeds -> replaces error toast with success + "Desfazer".
    markSpy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    expect(
      await screen.findByText(FEEDBACK_LABELS.markedRead('Horizonte Azul')),
    ).toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_LABELS.markFailed)).not.toBeInTheDocument();
    expect((await progressRepo.getByWorkFileId(series.files[0]!.id))?.completed).toBe(true);
    expect((await progressRepo.getByWorkFileId(series.files[1]!.id))?.completed).toBe(true);

    // 2. Navigate away and trigger a failed Undo, then Retry Undo -> exact page is restored!
    await act(async () => {
      await router.navigate('/configuracoes');
    });
    const undoSpy = vi
      .spyOn(progressRepo, 'undoMark')
      .mockRejectedValueOnce(new Error('undo fail'));
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.undo }));

    expect(await screen.findByText(FEEDBACK_LABELS.undoFailed)).toBeInTheDocument();

    undoSpy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(async () => {
      const first = await progressRepo.getByWorkFileId(series.files[0]!.id);
      const second = await progressRepo.getByWorkFileId(series.files[1]!.id);
      expect(first?.completed).toBe(false);
      expect(first?.locator).toEqual({ type: 'cbz', pageIndex: 11, total: 20 });
      expect(first?.fraction).toBe(0.6);
      expect(second?.completed).toBe(false);
      expect(second?.fraction).toBe(0);
    });
    expect(screen.queryByText(FEEDBACK_LABELS.undoFailed)).not.toBeInTheDocument();
  });

  it('replaces the previous mark toast for the same work when toggled again', async () => {
    await seedWork({ title: 'Conto Único', kind: 'book' });
    await renderApp('/');

    const panel = await screen.findByRole('tabpanel');
    const card = within(panel).getByRole('link', { name: 'Conto Único' }).closest('article')!;

    const menuButton = within(card).getByRole('button', { name: 'Mais opções de Conto Único' });
    fireEvent.click(menuButton);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Marcar como lida' }));
    expect(await screen.findByText(FEEDBACK_LABELS.markedRead('Conto Único'))).toBeInTheDocument();

    fireEvent.click(menuButton);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Marcar como não lida' }));
    expect(
      await screen.findByText(FEEDBACK_LABELS.markedUnread('Conto Único')),
    ).toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_LABELS.markedRead('Conto Único'))).not.toBeInTheDocument();
  });

  it('uses busy button on delete confirmation, shows retryable error toast on failure, and never offers undo', async () => {
    const created = await seedWork({ title: 'Obra Apagável', kind: 'comic' });
    const router = await renderApp('/');

    const panel = await screen.findByRole('tabpanel');
    const card = within(panel).getByRole('link', { name: 'Obra Apagável' }).closest('article')!;
    fireEvent.click(within(card).getByRole('button', { name: 'Mais opções de Obra Apagável' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remover da biblioteca' }));

    const dialog = screen.getByRole('dialog', { name: 'Remover Obra Apagável?' });
    expect(
      within(dialog).getByText(
        'O arquivo (512 B) será apagado deste aparelho. Não dá para desfazer.',
      ),
    ).toBeInTheDocument();
    const confirmButton = within(dialog).getByRole('button', { name: 'Remover' });

    let rejectDelete: (error: Error) => void = () => undefined;
    const deleteSpy = vi.spyOn(workRepo, 'softDeleteWork').mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          rejectDelete = reject;
        }),
    );

    fireEvent.click(confirmButton);
    await waitFor(() => expect(confirmButton).toHaveAttribute('aria-busy', 'true'));
    expect(confirmButton).not.toBeDisabled();

    act(() => rejectDelete(new Error('delete failed')));
    expect(await screen.findByText(FEEDBACK_LABELS.deleteWorkFailed)).toBeInTheDocument();
    expect(confirmButton).not.toHaveAttribute('aria-busy', 'true');

    // Close dialog and navigate away: toast retry still deletes the work cleanly, with no undo.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await act(async () => {
      await router.navigate('/configuracoes');
    });

    deleteSpy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(async () => {
      expect(await workRepo.get(created.work.id)).toBeUndefined();
    });
    expect(screen.queryByText(FEEDBACK_LABELS.deleteWorkFailed)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: FEEDBACK_LABELS.undo })).not.toBeInTheDocument();
  });

  it('counts the works on screen and finds them by title or author, ignoring accents', async () => {
    const { work } = await seedWork({ title: 'Arquitetura do Silêncio', kind: 'book' });
    await workRepo.update(work.id, { authors: ['Helena Vasconcelos', 'João Ávila'] });
    await seedWork({ title: 'Cartas do Mar', kind: 'book' });

    const router = await renderApp('/');
    expect(await screen.findByText('2 obras')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
    expect(screen.getByText('Helena Vasconcelos, João Ávila')).toBeInTheDocument();

    for (const term of ['avila', 'HELENA', 'silencio']) {
      await act(async () => {
        await router.navigate(`/?q=${term}`);
      });
      expect(screen.getByText('1 obra')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Arquitetura do Silêncio' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Cartas do Mar' })).not.toBeInTheDocument();
    }
  });

  it('shows the file details of a series, starting on the current file, and returns the focus', async () => {
    const series = await seedWork({
      title: 'Crônicas da Neblina',
      fileLabels: ['Cap. 1', 'Cap. 2', 'Cap. 3'],
    });
    await progressRepo.markRead([series.files[0]!.id]);

    await renderApp('/');
    const menuButton = await screen.findByRole('button', {
      name: 'Mais opções de Crônicas da Neblina',
    });
    fireEvent.click(menuButton);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Detalhes do arquivo' }));

    const dialog = screen.getByRole('dialog', { name: 'Detalhes do arquivo' });
    expect(within(dialog).getAllByRole('tab')).toHaveLength(3);
    expect(within(dialog).getByRole('tab', { name: 'Cap. 2', selected: true })).toBeInTheDocument();
    expect(within(dialog).getByText(series.files[1]!.fileName)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(menuButton).toHaveFocus();
  });

  it('keeps a category called "Documentos" beside the fixed pill: opens, links and reorders', async () => {
    const pdf = await seedWork({ title: 'Manual de Campo', kind: 'document' });
    const mine = await seedWork({ title: 'Obra Guardada', kind: 'comic' });
    // Saved before "Documentos" was a fixed name: the repository refuses to create it today.
    const old = categorySchema.parse({
      id: newId(),
      ownerId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
      name: 'Documentos',
      sortIndex: 0,
    });
    await db.categories.add(old);
    const other = await categoryRepo.create('Favoritos');
    await workCategoryRepo.setCategoriesForWork(mine.work.id, [old.id]);

    const router = await renderApp('/');
    const pills = await screen.findAllByRole('tab', { name: 'Documentos' });
    expect(pills).toHaveLength(2);
    const [fixed, category] = pills as [HTMLElement, HTMLElement];

    fireEvent.click(category);
    expect(router.state.location.search).toBe(`?aba=${old.id}`);
    expect(screen.getByRole('link', { name: 'Obra Guardada' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: pdf.work.title })).not.toBeInTheDocument();

    fireEvent.click(fixed);
    expect(router.state.location.search).toBe('?aba=document');
    expect(screen.getByRole('link', { name: pdf.work.title })).toBeInTheDocument();

    await act(async () => {
      await router.navigate(`/?aba=${old.id}`);
    });
    expect(category).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Editar categorias' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Mover para baixo' })[0]!);
    await waitFor(async () => {
      expect((await categoryRepo.listOrdered()).map((row) => row.id)).toEqual([other.id, old.id]);
    });
  });

  it('shows the hint only on an empty category', async () => {
    await seedWork({ title: 'Obra Solta', kind: 'book' });
    const empty = await categoryRepo.create('Favoritos');

    const router = await renderApp(`/?aba=${empty.id}`);
    expect(await screen.findByText('Nada em Favoritos')).toBeInTheDocument();
    expect(screen.getByText('Adicione obras pelo menu de cada capa.')).toBeInTheDocument();
    expect(screen.getByText('0 obras')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ver todas as obras' }));
    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('link', { name: 'Obra Solta' })).toBeInTheDocument();
  });

  it('keeps year and progress on the compact card', async () => {
    const single = await seedWork({ title: 'Livro Único', kind: 'book', year: 2021 });
    await progressRepo.recordReadingSession({
      workFileId: single.files[0]!.id,
      locator: { type: 'epub', cfi: 'epubcfi(/6/2)', fraction: 0.4 },
      fraction: 0.4,
      reachedEnd: false,
    });
    await appSettingsRepo.update({ gridDensity: 'compact', showContinueReading: false });

    await renderApp('/');
    const card = (await screen.findByRole('link', { name: 'Livro Único' })).closest('article')!;
    expect(within(card).getByText('2021')).toBeInTheDocument();
    expect(
      within(card).getByRole('progressbar', { name: 'Progresso de Livro Único' }),
    ).toHaveAttribute('aria-valuenow', '40');
  });

  it('puts sort and density in one sheet on a phone, with the menu as a sheet too', async () => {
    // Only the sheet query matches: a phone.
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === SHEET_QUERY,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    const { work } = await seedWork({ title: 'Obra de Bolso', kind: 'comic' });
    await workRepo.update(work.id, { authors: ['Lucas Andrade'] });

    await renderApp('/');
    // On phones, Editar categorias leaves the pills row and moves to the bottom of the options sheet.
    expect(screen.queryByRole('button', { name: 'Editar categorias' })).not.toBeInTheDocument();

    const optionsButton = await screen.findByRole('button', { name: 'Ordem e exibição' });
    fireEvent.click(optionsButton);

    const options = screen.getByRole('dialog', { name: 'Ordem e exibição' });
    expect(within(options).getByLabelText('Ordenar')).toBeInTheDocument();
    fireEvent.click(within(options).getByRole('button', { name: 'Lista' }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.gridDensity).toBe('list'));

    // Editar categorias is the last control inside the options sheet, closes the sheet before
    // opening the categories dialog, and closing that dialog returns focus to the sheet trigger.
    const sheetButtons = within(options).getAllByRole('button');
    const manageButton = within(options).getByRole('button', { name: 'Editar categorias' });
    expect(sheetButtons.at(-1)).toBe(manageButton);

    fireEvent.click(manageButton);
    expect(screen.queryByRole('dialog', { name: 'Ordem e exibição' })).not.toBeInTheDocument();
    const categoriesDialog = await screen.findByRole('dialog', { name: 'Editar categorias' });
    fireEvent.keyDown(categoriesDialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Editar categorias' })).not.toBeInTheDocument();
    expect(optionsButton).toHaveFocus();

    fireEvent.click(await screen.findByRole('button', { name: 'Mais opções de Obra de Bolso' }));
    const sheet = screen.getByRole('dialog', { name: 'Obra de Bolso' });
    expect(within(sheet).getByText('Lucas Andrade')).toBeInTheDocument();
    for (const name of [
      'Marcar como lida',
      'Categorias',
      'Detalhes do arquivo',
      'Remover da biblioteca',
    ]) {
      expect(within(sheet).getByRole('button', { name })).toBeInTheDocument();
    }

    fireEvent.click(within(sheet).getByRole('button', { name: 'Remover da biblioteca' }));
    expect(
      await screen.findByRole('dialog', { name: 'Remover Obra de Bolso?' }),
    ).toBeInTheDocument();
  });
});

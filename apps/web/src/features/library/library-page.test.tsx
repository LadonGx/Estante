import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  toSortTitle,
  type FileFormat,
  type Work,
  type WorkFile,
  type WorkKind,
  defaultWorkFields,
} from '@estante/shared';
import { mockViewport, renderApp } from '../../app/test-utils';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { initAppSettings } from '../../data/app-settings-init';
import { resetDbForTests } from '../../data/db';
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
  setFileStore(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

describe('LibraryPage (/)', () => {
  it('shows the empty library state with "Importar arquivos" and hides tabs and toolbar', async () => {
    const router = await renderApp('/');

    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
    expect(await screen.findByText('Sua estante está vazia')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Densidade' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivos' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/importar');
    });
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

    expect(await screen.findByText('Nenhuma obra encontrada')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importar arquivos' })).not.toBeInTheDocument();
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

    // An empty tab without search shows "Nenhuma obra encontrada" without "Limpar busca" or import button.
    fireEvent.click(screen.getByRole('tab', { name: 'Documentos' }));
    expect(screen.getByText('Nenhuma obra encontrada')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Limpar busca' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importar arquivos' })).not.toBeInTheDocument();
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
    expect(within(singleCard).queryByTestId('unread-badge')).not.toBeInTheDocument();
    expect(within(singleCard).getByText('2021')).toBeInTheDocument();
    expect(
      within(singleCard).getByRole('progressbar', { name: 'Progresso de Livro Único' }),
    ).toHaveAttribute('aria-valuenow', '40');

    const seriesLink = within(panel).getByRole('link', { name: 'Série Longa' });
    expect(seriesLink).toHaveAttribute('href', `/obra/${series.work.id}`);
    const seriesCard = seriesLink.closest('article')!;
    // Cap. 1 and Cap. 4 are unread (Cap. 2 & Cap. 3 completed) → unreadCount = 2.
    expect(within(seriesCard).getByTestId('unread-badge')).toHaveTextContent('2');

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

  it('renders right read-toggle menu labels, toggles progress, and confirms work deletion', async () => {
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

    // Single-file card menu: "Marcar como lido" -> after clicking, becomes "Marcar como não lido".
    const singleCard = within(panel).getByRole('link', { name: 'Conto Curto' }).closest('article')!;
    const singleMenuButton = within(singleCard).getByRole('button', { name: 'Mais opções' });
    expect(singleCard.querySelector('a')?.contains(singleMenuButton)).toBe(false);

    fireEvent.click(singleMenuButton);
    expect(screen.getByRole('menuitem', { name: 'Abrir' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Categorias…' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Marcar como lido' }));

    await waitFor(async () => {
      expect((await progressRepo.getByWorkFileId(single.files[0]!.id))?.completed).toBe(true);
    });
    fireEvent.click(within(singleCard).getByRole('button', { name: 'Mais opções' }));
    const markUnreadItem = await screen.findByRole('menuitem', { name: 'Marcar como não lido' });
    expect(markUnreadItem).toBeInTheDocument();
    fireEvent.keyDown(markUnreadItem, { key: 'Escape' });

    // Multi-file card menu: "Marcar tudo como lido" -> hides unread badge & flips to "Marcar tudo como não lido".
    const seriesCard = within(panel).getByRole('link', { name: 'Saga Tripla' }).closest('article')!;
    expect(within(seriesCard).getByTestId('unread-badge')).toHaveTextContent('3');
    fireEvent.click(within(seriesCard).getByRole('button', { name: 'Mais opções' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Marcar tudo como lido' }));

    await waitFor(() => {
      expect(within(seriesCard).queryByTestId('unread-badge')).not.toBeInTheDocument();
    });

    // Open menu once: verifies "Marcar tudo como não lido", then deletes via confirm dialog.
    fireEvent.click(within(seriesCard).getByRole('button', { name: 'Mais opções' }));
    expect(
      await screen.findByRole('menuitem', { name: 'Marcar tudo como não lido' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Excluir' }));

    const dialog = screen.getByRole('dialog', { name: 'Excluir' });
    expect(
      within(dialog).getByText('Excluir “Saga Tripla”? Os arquivos serão apagados deste aparelho.'),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));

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
    expect(await screen.findByText('Nenhuma obra encontrada')).toBeInTheDocument();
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
    fireEvent.click(within(card).getByRole('button', { name: 'Mais opções' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Marcar tudo como lido' }));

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

    fireEvent.click(within(card).getByRole('button', { name: 'Mais opções' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Marcar como lido' }));
    expect(await screen.findByText(FEEDBACK_LABELS.markedRead('Conto Único'))).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: 'Mais opções' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Marcar como não lido' }));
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
    fireEvent.click(within(card).getByRole('button', { name: 'Mais opções' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Excluir' }));

    const dialog = screen.getByRole('dialog', { name: 'Excluir' });
    const confirmButton = within(dialog).getByRole('button', { name: 'Excluir' });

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
});

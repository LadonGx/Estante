import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockViewport, renderApp } from '../../app/test-utils';
import { COMIC_KIND_LABELS, IMPORT_LABELS } from '../../constants/labels';
import { initAppSettings } from '../../data/app-settings-init';
import { resetDbForTests } from '../../data/db';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { appSettingsRepo } from '../../data/repos';
import {
  setImportQueueForTests,
  type BatchComicKind,
  type ImportQueue,
  type ImportQueueItem,
  type ImportQueueStatus,
} from './import-queue';

interface QueueDouble extends ImportQueue {
  readonly addCalls: Array<{ files: readonly File[]; batchKind: BatchComicKind }>;
  readonly resumeCalls: number;
  readonly removeCalls: string[];
  setItems(next: readonly ImportQueueItem[]): void;
  setStatus(next: ImportQueueStatus): void;
  setState(nextItems: readonly ImportQueueItem[], nextStatus: ImportQueueStatus): void;
}

function createQueueDouble(
  initialItems: readonly ImportQueueItem[] = [],
  initialStatus: ImportQueueStatus = { state: 'idle', missingBytes: null },
): QueueDouble {
  let snapshot: readonly ImportQueueItem[] = [...initialItems];
  let status: ImportQueueStatus = initialStatus;
  let resumeCalls = 0;
  let nextId = 1;
  const addCalls: Array<{ files: readonly File[]; batchKind: BatchComicKind }> = [];
  const removeCalls: string[] = [];
  const listeners = new Set<() => void>();

  function emit(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  return {
    get addCalls() {
      return addCalls;
    },
    get resumeCalls() {
      return resumeCalls;
    },
    get removeCalls() {
      return removeCalls;
    },
    add(files: readonly File[], batchKind: BatchComicKind): void {
      addCalls.push({ files: [...files], batchKind });
      const added: ImportQueueItem[] = files.map((file) => ({
        id: `added-${nextId++}`,
        fileName: file.name,
        displayName: file.name.replace(/\.[^.]+$/, ''),
        state: 'queued',
      }));
      snapshot = [...snapshot, ...added];
      emit();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot(): readonly ImportQueueItem[] {
      return snapshot;
    },
    getStatus(): ImportQueueStatus {
      return status;
    },
    resume(): void {
      resumeCalls += 1;
      if (status.state !== 'paused') return;
      status = { state: 'running', missingBytes: null };
      emit();
    },
    remove(itemId: string): void {
      removeCalls.push(itemId);
      snapshot = snapshot.filter((item) => item.id !== itemId);
      const hasWaiting = snapshot.some(
        (item) => item.state === 'queued' || item.state === 'paused',
      );
      if (status.state === 'paused' && !hasWaiting) {
        status = { state: 'idle', missingBytes: null };
      }
      emit();
    },
    setItems(next: readonly ImportQueueItem[]): void {
      snapshot = [...next];
      emit();
    },
    setStatus(next: ImportQueueStatus): void {
      status = next;
      emit();
    },
    setState(nextItems: readonly ImportQueueItem[], nextStatus: ImportQueueStatus): void {
      snapshot = [...nextItems];
      status = nextStatus;
      emit();
    },
  };
}

function fileTransfer(files: File[]) {
  return { types: ['Files'], files, dropEffect: 'move' };
}

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(async () => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  window.localStorage.clear();
  await resetDbForTests();
  await initAppSettings();
  setFileStore(new MemoryFileStore());
  setImportQueueForTests(createQueueDouble());
  mockViewport(true);
});

afterEach(() => {
  cleanup();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
  setImportQueueForTests(null);
  setFileStore(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ImportPage (/importar)', () => {
  it('renders desktop and phone drop area copy and respects organizeByFileName', async () => {
    const first = await renderApp('/importar');

    expect(screen.getByRole('heading', { level: 1, name: 'Importar' })).toBeInTheDocument();
    expect(screen.getByText(IMPORT_LABELS.subtitle)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: IMPORT_LABELS.dropTitle }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(`${IMPORT_LABELS.acceptedFormats} ${IMPORT_LABELS.namesFromFile}`),
    ).toBeInTheDocument();

    // Turning organizeByFileName off removes the file-name hint.
    await act(async () => {
      await appSettingsRepo.update({ organizeByFileName: false });
    });
    expect(await screen.findByText(IMPORT_LABELS.acceptedFormats)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(IMPORT_LABELS.namesFromFile))).not.toBeInTheDocument();

    // Phone viewport shows the mobile title ("Escolha seus arquivos").
    await act(async () => {
      await first.navigate('/historico');
    });
    mockViewport(false);
    await act(async () => {
      await first.navigate('/importar');
    });
    expect(
      await screen.findByRole('heading', { level: 2, name: IMPORT_LABELS.pickTitle }),
    ).toBeInTheDocument();
    expect(screen.queryByText(IMPORT_LABELS.dropTitle)).not.toBeInTheDocument();
  });

  it('keeps the chosen comic kind for file picks and window drops even when saving fails or is pending', async () => {
    const queue = createQueueDouble();
    setImportQueueForTests(queue);

    // Saved setting is Mangá: picker starts with Mangá selected.
    await appSettingsRepo.update({ defaultComicKind: 'manga' });
    await renderApp('/importar');

    const group = screen.getByRole('radiogroup', { name: COMIC_KIND_LABELS.label });
    expect(within(group).getByRole('radio', { name: COMIC_KIND_LABELS.manga })).toBeChecked();

    // Make saving fail: switching to HQ still applies to both picker and window drop.
    vi.spyOn(appSettingsRepo, 'update').mockRejectedValue(new Error('quota'));
    fireEvent.click(within(group).getByRole('radio', { name: COMIC_KIND_LABELS.comic }));
    expect(within(group).getByRole('radio', { name: COMIC_KIND_LABELS.comic })).toBeChecked();

    const picked = new File(['abc'], 'cronicas-01.cbz');
    fireEvent.change(screen.getByLabelText(IMPORT_LABELS.fileInput), {
      target: { files: [picked] },
    });
    expect(queue.addCalls).toHaveLength(1);
    expect(queue.addCalls[0]).toEqual({ files: [picked], batchKind: 'comic' });

    const dropped = new File(['def'], 'cronicas-02.cbz');
    const dropArea = screen.getByTestId('import-drop-area');
    fireEvent.drop(dropArea, { dataTransfer: fileTransfer([dropped]) });

    // Single drop enters the queue exactly once (handled by FileDrop, not duplicated by ImportPage).
    expect(queue.addCalls).toHaveLength(2);
    expect(queue.addCalls[1]).toEqual({ files: [dropped], batchKind: 'comic' });

    // Dropping outside the drop area also enters once with the local choice.
    const outside = new File(['ghi'], 'cronicas-03.cbz');
    fireEvent.drop(document.body, { dataTransfer: fileTransfer([outside]) });
    expect(queue.addCalls).toHaveLength(3);
    expect(queue.addCalls[2]).toEqual({ files: [outside], batchKind: 'comic' });

    // Even when saving stays pending indefinitely, switching back to Mangá applies immediately.
    vi.spyOn(appSettingsRepo, 'update').mockImplementation(() => new Promise(() => {}));
    fireEvent.click(within(group).getByRole('radio', { name: COMIC_KIND_LABELS.manga }));
    const pendingFile = new File(['jkl'], 'cronicas-04.cbz');
    fireEvent.drop(dropArea, { dataTransfer: fileTransfer([pendingFile]) });
    expect(queue.addCalls).toHaveLength(4);
    expect(queue.addCalls[3]).toEqual({ files: [pendingFile], batchKind: 'manga' });
  });

  it('renders queue count, outcomes, covers, actions, determinate and indeterminate progress bars', async () => {
    const fileStore = new MemoryFileStore();
    await fileStore.put('covers/work-1.webp', new Blob(['img'], { type: 'image/webp' }));
    setFileStore(fileStore);
    vi.stubGlobal(
      'URL',
      Object.assign({}, URL, {
        createObjectURL: vi.fn(() => 'blob:cover-1'),
        revokeObjectURL: vi.fn(),
      }),
    );

    const queue = createQueueDouble(
      [
        {
          id: '1',
          fileName: 'cronicas_05.cbz',
          displayName: 'Crônicas da Neblina, Cap. 5',
          state: 'done',
          workId: 'work-1',
          coverKey: 'covers/work-1.webp',
          outcome: 'joined',
        },
        {
          id: '2',
          fileName: 'valkiria_01.cbr',
          displayName: 'Valkíria de Ferro, Vol. 1',
          state: 'done',
          workId: 'work-2',
          outcome: 'new',
        },
        {
          id: '3',
          fileName: 'cartas_02.cbz',
          displayName: 'Cartas do Mar Interior, Cap. 2',
          state: 'done',
          workId: 'work-3',
          outcome: 'restored',
        },
        {
          id: '4',
          fileName: 'arquitetura.epub',
          displayName: 'Arquitetura do Silêncio',
          state: 'duplicate',
          workId: 'work-4',
          outcome: 'duplicate',
        },
        {
          id: '10',
          fileName: 'farol_02.cbz',
          displayName: 'Farol de Cinza, Cap. 2',
          state: 'done',
          workId: 'work-5',
          outcome: 'new-with-synopsis',
        },
        {
          id: '5',
          fileName: 'horizonte_03.cbz',
          displayName: 'Horizonte de Cobre, Cap. 3',
          state: 'reading',
          percent: 68,
        },
        {
          id: '6',
          fileName: 'farol_01.cbr',
          displayName: 'Farol de Cinza, Vol. 1',
          state: 'converting',
        },
        {
          id: '7',
          fileName: 'rascunhos.cbz',
          displayName: 'Rascunhos antigos',
          state: 'error',
          message: 'Arquivo corrompido ou ilegível',
        },
        {
          id: '8',
          fileName: 'proximo.cbz',
          displayName: 'Próximo capítulo',
          state: 'queued',
        },
      ],
      { state: 'running', missingBytes: null },
    );
    setImportQueueForTests(queue);

    await renderApp('/importar');

    // 4 done items (joined + new + restored + new-with-synopsis) out of 9 total; duplicate is
    // not counted as ready.
    expect(screen.getByText('4 de 9 prontos')).toBeInTheDocument();
    const libraryLink = screen.getByRole('link', { name: IMPORT_LABELS.goToLibrary });
    expect(libraryLink).toHaveAttribute('href', '/');

    // Every outcome has its text and Ver obra link.
    expect(screen.getByText('Crônicas da Neblina, Cap. 5')).toBeInTheDocument();
    expect(screen.getByText(IMPORT_LABELS.outcomes.joined)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: IMPORT_LABELS.viewWorkOf('Crônicas da Neblina, Cap. 5') }),
    ).toHaveAttribute('href', '/obra/work-1');

    expect(screen.getByText(IMPORT_LABELS.outcomes.new)).toBeInTheDocument();
    expect(screen.getByText(IMPORT_LABELS.outcomes['new-with-synopsis'])).toBeInTheDocument();
    expect(screen.getByText(IMPORT_LABELS.outcomes.restored)).toBeInTheDocument();
    expect(screen.getByText(IMPORT_LABELS.outcomes.duplicate)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: IMPORT_LABELS.viewWorkOf('Arquitetura do Silêncio') }),
    ).toHaveAttribute('href', '/obra/work-4');

    // Cover image resolves for items with coverKey.
    await vi.waitFor(() => {
      const img = document.querySelector('img[src="blob:cover-1"]');
      expect(img).not.toBeNull();
    });

    // Determinate reading bar has aria-valuenow and percent text.
    const readingBar = screen.getByRole('progressbar', {
      name: IMPORT_LABELS.progressOf('Horizonte de Cobre, Cap. 3'),
    });
    expect(readingBar).toHaveAttribute('aria-valuenow', '68');
    expect(screen.getByText('68%')).toBeInTheDocument();

    // Indeterminate converting bar has role="progressbar" without aria-valuenow.
    const convertingBar = screen.getByRole('progressbar', {
      name: IMPORT_LABELS.progressOf('Farol de Cinza, Vol. 1'),
    });
    expect(convertingBar).not.toHaveAttribute('aria-valuenow');
    expect(screen.getByText(IMPORT_LABELS.states.converting)).toBeInTheDocument();

    // Extracting and saving states also render indeterminate progress bars.
    act(() => {
      queue.setItems([
        {
          id: '6',
          fileName: 'farol_01.cbr',
          displayName: 'Farol de Cinza, Vol. 1',
          state: 'extracting',
        },
        {
          id: '9',
          fileName: 'farol_02.cbz',
          displayName: 'Farol de Cinza, Vol. 2',
          state: 'saving',
        },
      ]);
    });
    expect(screen.getByText(IMPORT_LABELS.states.extracting)).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', {
        name: IMPORT_LABELS.progressOf('Farol de Cinza, Vol. 1'),
      }),
    ).not.toHaveAttribute('aria-valuenow');
    expect(screen.getByText(IMPORT_LABELS.states.saving)).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', {
        name: IMPORT_LABELS.progressOf('Farol de Cinza, Vol. 2'),
      }),
    ).not.toHaveAttribute('aria-valuenow');
  });

  it('shows error and queued item states cleanly without extra bars or actions', async () => {
    const queue = createQueueDouble([
      {
        id: '7',
        fileName: 'rascunhos.cbz',
        displayName: 'Rascunhos antigos',
        state: 'error',
        message: 'Arquivo corrompido ou ilegível',
      },
      {
        id: '8',
        fileName: 'proximo.cbz',
        displayName: 'Próximo capítulo',
        state: 'queued',
      },
    ]);
    setImportQueueForTests(queue);

    await renderApp('/importar');

    // Error item shows its message and Remover button.
    expect(screen.getByText('Arquivo corrompido ou ilegível')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: IMPORT_LABELS.removeItem('Rascunhos antigos') }),
    ).toBeInTheDocument();

    // Queued item has no action button and no progress bar.
    expect(screen.getByText(IMPORT_LABELS.states.queued)).toBeInTheDocument();
    expect(
      screen.queryByRole('progressbar', { name: IMPORT_LABELS.progressOf('Próximo capítulo') }),
    ).not.toBeInTheDocument();
  });

  it('uses singular readyCount when there is 1 ready item of 1 total', async () => {
    const queue = createQueueDouble([
      {
        id: '1',
        fileName: 'unico.cbz',
        displayName: 'Obra Única',
        state: 'done',
        workId: 'work-1',
        outcome: 'new',
      },
    ]);
    setImportQueueForTests(queue);

    await renderApp('/importar');
    expect(screen.getByText('1 de 1 pronto')).toBeInTheDocument();
  });

  it('opens the no-space dialog once per pause, handles missingBytes with and without estimate, and keeps Continuar visible', async () => {
    const queue = createQueueDouble(
      [
        {
          id: '1',
          fileName: 'cronicas_01.cbz',
          displayName: 'Crônicas da Neblina, Cap. 1',
          state: 'done',
          workId: 'work-1',
          outcome: 'new',
        },
        {
          id: '2',
          fileName: 'cronicas_02.cbz',
          displayName: 'Crônicas da Neblina, Cap. 2',
          state: 'reading',
          percent: 30,
        },
      ],
      { state: 'running', missingBytes: null },
    );
    setImportQueueForTests(queue);

    const router = await renderApp('/importar');

    // Trigger first pause with a known estimate (86 MB).
    act(() => {
      queue.setState(
        [
          queue.getSnapshot()[0]!,
          {
            id: '2',
            fileName: 'cronicas_02.cbz',
            displayName: 'Crônicas da Neblina, Cap. 2',
            state: 'paused',
          },
        ],
        { state: 'paused', missingBytes: 86 * 1024 * 1024 },
      );
    });

    const dialog = screen.getByRole('dialog', { name: IMPORT_LABELS.noSpaceDialog.title });
    expect(dialog).toBeVisible();
    expect(
      within(dialog).getByText(
        'Faltam cerca de 86 MB para o próximo arquivo. A fila parou, e o que já entrou está salvo.',
      ),
    ).toBeInTheDocument();

    // Header shows "Parada por falta de espaço" instead of the ready count, plus Continuar.
    expect(screen.getByText(IMPORT_LABELS.outOfSpace)).toBeInTheDocument();
    expect(screen.queryByText(/de 2 prontos/)).not.toBeInTheDocument();

    // Cancelar only closes the dialog; Continuar stays visible.
    fireEvent.click(
      within(dialog).getByRole('button', { name: IMPORT_LABELS.noSpaceDialog.cancel }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: IMPORT_LABELS.resume })).toBeVisible();

    // Adding files while paused does NOT reopen the dialog.
    act(() => {
      queue.add([new File(['more'], 'cronicas_03.cbz')], 'comic');
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Leaving /importar and coming back in the SAME pause does NOT reopen the dialog.
    await act(async () => {
      await router.navigate('/');
    });
    await act(async () => {
      await router.navigate('/importar');
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: IMPORT_LABELS.resume })).toBeVisible();

    // Clicking Continuar resumes the queue; a subsequent pause opens the dialog again.
    fireEvent.click(screen.getByRole('button', { name: IMPORT_LABELS.resume }));
    expect(queue.resumeCalls).toBe(1);

    // Pause again WITHOUT an estimate (missingBytes: null).
    act(() => {
      queue.setStatus({ state: 'paused', missingBytes: null });
    });

    const secondDialog = screen.getByRole('dialog', { name: IMPORT_LABELS.noSpaceDialog.title });
    expect(secondDialog).toBeVisible();
    expect(
      within(secondDialog).getByText(
        'Falta espaço para o próximo arquivo. A fila parou, e o que já entrou está salvo.',
      ),
    ).toBeInTheDocument();

    // Ver armazenamento goes to /configuracoes#armazenamento.
    const storageLink = within(secondDialog).getByRole('link', {
      name: IMPORT_LABELS.noSpaceDialog.viewStorage,
    });
    expect(storageLink).toHaveAttribute('href', '/configuracoes#armazenamento');
    fireEvent.click(storageLink);
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe('/configuracoes');
      expect(router.state.location.hash).toBe('#armazenamento');
    });
  });

  it('opens the no-space dialog when navigating to /importar during a new pause that started elsewhere', async () => {
    const queue = createQueueDouble(
      [
        {
          id: '1',
          fileName: 'cronicas_01.cbz',
          displayName: 'Crônicas da Neblina, Cap. 1',
          state: 'paused',
        },
      ],
      { state: 'paused', missingBytes: null },
    );
    setImportQueueForTests(queue);

    // User starts on Biblioteca while queue is paused, then navigates to /importar.
    const router = await renderApp('/');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => {
      await router.navigate('/importar');
    });
    const dialog = await screen.findByRole('dialog', { name: IMPORT_LABELS.noSpaceDialog.title });
    expect(dialog).toBeVisible();

    // Close it, leave, resume and pause again while away -> returning opens the dialog once more.
    fireEvent.click(
      within(dialog).getByRole('button', { name: IMPORT_LABELS.noSpaceDialog.cancel }),
    );
    await act(async () => {
      await router.navigate('/');
    });
    act(() => {
      queue.resume();
    });
    act(() => {
      queue.setStatus({ state: 'paused', missingBytes: 12 * 1024 * 1024 });
    });

    await act(async () => {
      await router.navigate('/importar');
    });
    const reopened = await screen.findByRole('dialog', { name: IMPORT_LABELS.noSpaceDialog.title });
    expect(reopened).toBeVisible();
    expect(within(reopened).getByText(/Faltam cerca de 12 MB/)).toBeInTheDocument();
  });

  it('moves focus to a sensible control and never to document.body after Remover', async () => {
    const queue = createQueueDouble([
      {
        id: '1',
        fileName: 'falha-1.cbz',
        displayName: 'Falha Um',
        state: 'error',
        message: 'Arquivo corrompido ou ilegível',
      },
      {
        id: '2',
        fileName: 'falha-2.cbz',
        displayName: 'Falha Dois',
        state: 'error',
        message: 'Arquivo corrompido ou ilegível',
      },
      {
        id: '3',
        fileName: 'falha-3.cbz',
        displayName: 'Falha Três',
        state: 'error',
        message: 'Arquivo corrompido ou ilegível',
      },
    ]);
    setImportQueueForTests(queue);

    await renderApp('/importar');

    // Remove middle item -> focus moves to next item's Remover button.
    const removeTwo = screen.getByRole('button', { name: IMPORT_LABELS.removeItem('Falha Dois') });
    removeTwo.focus();
    fireEvent.click(removeTwo);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: IMPORT_LABELS.removeItem('Falha Três') }),
    );
    expect(document.activeElement).not.toBe(document.body);

    // Remove last item -> focus moves to previous item's Remover button.
    fireEvent.click(screen.getByRole('button', { name: IMPORT_LABELS.removeItem('Falha Três') }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: IMPORT_LABELS.removeItem('Falha Um') }),
    );
    expect(document.activeElement).not.toBe(document.body);

    // Remove the last remaining item (queue becomes empty) -> focus moves to Escolher arquivos.
    fireEvent.click(screen.getByRole('button', { name: IMPORT_LABELS.removeItem('Falha Um') }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: IMPORT_LABELS.chooseFiles }),
    );
    expect(document.activeElement).not.toBe(document.body);
  });

  it('moves focus to queue action when removing the only actionable item while others are queued', async () => {
    const queue = createQueueDouble(
      [
        {
          id: '1',
          fileName: 'pausado.cbz',
          displayName: 'Horizonte de Cobre, Cap. 1',
          state: 'paused',
        },
        {
          id: '2',
          fileName: 'esperando.cbz',
          displayName: 'Horizonte de Cobre, Cap. 2',
          state: 'queued',
        },
      ],
      { state: 'paused', missingBytes: null },
    );
    setImportQueueForTests(queue);

    await renderApp('/importar');
    // Close the auto-opened no-space dialog first.
    fireEvent.click(screen.getByRole('button', { name: IMPORT_LABELS.noSpaceDialog.cancel }));

    const removeBtn = screen.getByRole('button', {
      name: IMPORT_LABELS.removeItem('Horizonte de Cobre, Cap. 1'),
    });
    removeBtn.focus();
    fireEvent.click(removeBtn);

    // Remaining item is queued (no action) while queue stays paused -> focus goes to Continuar.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: IMPORT_LABELS.resume }));
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('moves focus to Ir para a Biblioteca when removing a failed item while others are queued and not paused', async () => {
    const queue = createQueueDouble(
      [
        {
          id: '1',
          fileName: 'falha.cbz',
          displayName: 'Falha Única',
          state: 'error',
          message: 'Arquivo corrompido ou ilegível',
        },
        {
          id: '2',
          fileName: 'esperando.cbz',
          displayName: 'Próximo Capítulo',
          state: 'queued',
        },
      ],
      { state: 'running', missingBytes: null },
    );
    setImportQueueForTests(queue);

    await renderApp('/importar');

    const removeBtn = screen.getByRole('button', {
      name: IMPORT_LABELS.removeItem('Falha Única'),
    });
    removeBtn.focus();
    fireEvent.click(removeBtn);

    expect(document.activeElement).toBe(
      screen.getByRole('link', { name: IMPORT_LABELS.goToLibrary }),
    );
    expect(document.activeElement).not.toBe(document.body);
  });

  it('announces state changes to screen readers without announcing every percent tick', async () => {
    const queue = createQueueDouble(
      [
        {
          id: '1',
          fileName: 'cronicas_01.cbz',
          displayName: 'Crônicas da Neblina, Cap. 1',
          state: 'queued',
        },
      ],
      { state: 'running', missingBytes: null },
    );
    setImportQueueForTests(queue);

    await renderApp('/importar');

    const liveRegion = screen.getByRole('status');
    expect(liveRegion).toHaveAttribute('aria-live', 'polite');

    // Transition queued -> reading (10%): announces reading state.
    act(() => {
      queue.setItems([
        {
          id: '1',
          fileName: 'cronicas_01.cbz',
          displayName: 'Crônicas da Neblina, Cap. 1',
          state: 'reading',
          percent: 10,
        },
      ]);
    });
    expect(liveRegion).toHaveTextContent('Crônicas da Neblina, Cap. 1: Lendo');

    // Percent element must NOT sit inside an aria-live container.
    const percentNode = screen.getByText('10%');
    expect(percentNode.closest('[aria-live]')).toBeNull();

    // Updating percent from 10% -> 45% -> 90% leaves the live region untouched.
    const beforeTicks = liveRegion.textContent;
    act(() => {
      queue.setItems([
        {
          id: '1',
          fileName: 'cronicas_01.cbz',
          displayName: 'Crônicas da Neblina, Cap. 1',
          state: 'reading',
          percent: 45,
        },
      ]);
    });
    act(() => {
      queue.setItems([
        {
          id: '1',
          fileName: 'cronicas_01.cbz',
          displayName: 'Crônicas da Neblina, Cap. 1',
          state: 'reading',
          percent: 90,
        },
      ]);
    });
    expect(liveRegion.textContent).toBe(beforeTicks);

    // State change reading -> converting -> done announces each new state.
    act(() => {
      queue.setItems([
        {
          id: '1',
          fileName: 'cronicas_01.cbz',
          displayName: 'Crônicas da Neblina, Cap. 1',
          state: 'converting',
        },
      ]);
    });
    expect(liveRegion).toHaveTextContent('Crônicas da Neblina, Cap. 1: Convertendo');

    act(() => {
      queue.setItems([
        {
          id: '1',
          fileName: 'cronicas_01.cbz',
          displayName: 'Crônicas da Neblina, Cap. 1',
          state: 'done',
          workId: 'work-1',
          outcome: 'joined',
        },
      ]);
    });
    expect(liveRegion).toHaveTextContent(
      `Crônicas da Neblina, Cap. 1: ${IMPORT_LABELS.outcomes.joined}`,
    );

    // Pausing announces "Parada por falta de espaço".
    act(() => {
      queue.setState(
        [
          ...queue.getSnapshot(),
          {
            id: '2',
            fileName: 'cronicas_02.cbz',
            displayName: 'Crônicas da Neblina, Cap. 2',
            state: 'paused',
          },
        ],
        { state: 'paused', missingBytes: null },
      );
    });
    expect(liveRegion).toHaveTextContent(IMPORT_LABELS.outOfSpace);
  });

  it('renders 200 items with long names cleanly', async () => {
    const longName = 'Cronicas_da_Neblina_Edicao_Colecionador_Sem_Espacos_'.repeat(3) + 'Cap. 200';
    const manyItems: ImportQueueItem[] = Array.from({ length: 200 }, (_, index) => ({
      id: `item-${index + 1}`,
      fileName: `arquivo-${index + 1}.cbz`,
      displayName: index === 0 ? longName : `Crônicas da Neblina, Cap. ${index + 1}`,
      state: index < 100 ? 'done' : 'queued',
      workId: index < 100 ? 'work-1' : undefined,
      outcome: index < 100 ? 'joined' : undefined,
    }));
    const queue = createQueueDouble(manyItems, { state: 'running', missingBytes: null });
    setImportQueueForTests(queue);

    await renderApp('/importar');

    expect(screen.getByText('100 de 200 prontos')).toBeInTheDocument();
    expect(screen.getByText(longName)).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(200);
  });
});

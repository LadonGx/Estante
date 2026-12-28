import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultWorkFields, toSortTitle } from '@estante/shared';
import { IMPORT_LABELS } from '../constants/labels';
import { initAppSettings } from '../data/app-settings-init';
import { resetDbForTests } from '../data/db';
import { setFileStore } from '../data/file-store';
import { MemoryFileStore } from '../data/file-store/memory-file-store';
import { appSettingsRepo, workFileRepo, workRepo, type DatabaseStatus } from '../data/repos';
import { createImportQueue, setImportQueueForTests } from '../features/import/import-queue';
import { App, type DatabaseOpener } from './app';
import { DRAG_IDLE_MS, guardDocumentFileDrop } from './file-drop';
import { mockViewport, renderApp } from './test-utils';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [false, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: vi.fn(),
  }),
}));

function stalledQueue() {
  const queue = createImportQueue({
    port: { postMessage: vi.fn(), onMessage: () => () => undefined },
    fileStore: new MemoryFileStore(),
    ensurePersistentStorage: async () => true,
  });
  const add = vi.spyOn(queue, 'add');
  setImportQueueForTests(queue);
  return { queue, add };
}

function comic(name: string): File {
  return new File(['x'], name);
}

function fileTransfer(files: File[] = [comic('cronicas.cbz')]) {
  return { types: ['Files'], files, dropEffect: 'move' };
}

function textTransfer() {
  return { types: ['text/plain'], files: [], dropEffect: 'move' };
}

/** jsdom lacks `DragEvent` and `fireEvent.dragLeave` drops `relatedTarget`; `MouseEvent` preserves it. */
function dispatchDragLeave(
  target: Element | Document | Window,
  relatedTarget: EventTarget | null,
  dataTransfer: ReturnType<typeof fileTransfer>,
): void {
  const event = new MouseEvent('dragleave', {
    bubbles: true,
    cancelable: true,
    relatedTarget,
  });
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
  fireEvent(target, event);
}

function createStaticDatabase(status: DatabaseStatus): DatabaseOpener {
  return {
    open: vi.fn(async () => {}),
    getStatus: () => status,
    subscribe: () => () => {},
  };
}

async function seedLibraryWork(): Promise<void> {
  const work = await workRepo.create({
    title: 'Crônicas da Neblina',
    sortTitle: toSortTitle('Crônicas da Neblina'),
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
  });
  await workFileRepo.create({
    workId: work.id,
    fileName: 'cronicas-01.cbz',
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 512,
    sourceSha256: '1'.repeat(64),
    sha256: '1'.repeat(64),
    storageKey: 'files/cronicas-01.cbz',
    coverKey: null,
    label: 'Cap. 1',
    title: null,
    number: 1,
    volume: null,
    sortIndex: 1,
    pageCount: 20,
    importedAt: '2026-01-01T00:00:00.000Z',
  });
}

beforeEach(async () => {
  window.localStorage.clear();
  await resetDbForTests();
  await initAppSettings();
  setFileStore(new MemoryFileStore());
  mockViewport(true);
});

afterEach(() => {
  vi.useRealTimers();
  setImportQueueForTests(null);
  setFileStore(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('FileDrop', () => {
  it('accepts file drops over the whole window on Biblioteca with works, using the saved defaultComicKind', async () => {
    const { add } = stalledQueue();
    await seedLibraryWork();
    await appSettingsRepo.update({ defaultComicKind: 'manga' });
    await renderApp('/');
    await screen.findByRole('link', { name: 'Crônicas da Neblina' });

    const dropped = comic('horizontes.cbz');
    const transfer = fileTransfer([dropped]);

    fireEvent.dragEnter(document.body, { dataTransfer: transfer });
    expect(screen.getByText(IMPORT_LABELS.dropToImport)).toBeInTheDocument();

    expect(fireEvent.dragOver(document.body, { dataTransfer: transfer })).toBe(false);
    expect(transfer.dropEffect).toBe('copy');

    expect(fireEvent.drop(document.body, { dataTransfer: transfer })).toBe(false);
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();
    expect(add).toHaveBeenCalledExactlyOnceWith([dropped], 'manga');
  });

  it('accepts file drops on Importar outside its drop zone and never double-enqueues inside it', async () => {
    const { add } = stalledQueue();
    await renderApp('/importar');
    await screen.findByRole('heading', { level: 1, name: 'Importar' });

    // Inside ImportPage's own zone (already calls preventDefault and enqueues): must enter once.
    const insideFile = comic('dentro.cbz');
    const zone = screen.getByText('Arraste arquivos aqui ou escolha do dispositivo').parentElement!;
    fireEvent.dragEnter(zone, { dataTransfer: fileTransfer([insideFile]) });
    expect(screen.getByText(IMPORT_LABELS.dropToImport)).toBeInTheDocument();
    fireEvent.drop(zone, { dataTransfer: fileTransfer([insideFile]) });
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();
    expect(add).toHaveBeenCalledTimes(1);

    // Outside ImportPage's zone: FileDrop handles it once.
    add.mockClear();
    const outsideFile = comic('fora.cbz');
    const outsideTransfer = fileTransfer([outsideFile]);
    expect(fireEvent.dragOver(document.body, { dataTransfer: outsideTransfer })).toBe(false);
    expect(outsideTransfer.dropEffect).toBe('copy');
    expect(fireEvent.drop(document.body, { dataTransfer: outsideTransfer })).toBe(false);
    expect(add).toHaveBeenCalledExactlyOnceWith([outsideFile], 'comic');
  });

  it.each(['/novos', '/historico', '/configuracoes', '/ler/file-1', '/nao-existe'])(
    'refuses file drops with dropEffect="none" and shows no outline on %s',
    async (path) => {
      const { add } = stalledQueue();
      await renderApp(path);
      const transfer = fileTransfer();

      fireEvent.dragEnter(document.body, { dataTransfer: transfer });
      expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();

      expect(fireEvent.dragOver(document.body, { dataTransfer: transfer })).toBe(false);
      expect(transfer.dropEffect).toBe('none');
      expect(fireEvent.drop(document.body, { dataTransfer: transfer })).toBe(false);
      expect(add).not.toHaveBeenCalled();
    },
  );

  it('refuses file drops on full-screen UnsupportedBrowser and DatabaseScreen states', async () => {
    const { add } = stalledQueue();

    const first = render(
      <App checkOpfs={async () => false} database={createStaticDatabase('opening')} />,
    );
    await screen.findByText(/não permite guardar arquivos/);
    const unsupportedTransfer = fileTransfer();
    expect(fireEvent.dragOver(document.body, { dataTransfer: unsupportedTransfer })).toBe(false);
    expect(unsupportedTransfer.dropEffect).toBe('none');
    expect(fireEvent.drop(document.body, { dataTransfer: unsupportedTransfer })).toBe(false);
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();
    expect(add).not.toHaveBeenCalled();
    first.unmount();

    render(<App checkOpfs={async () => true} database={createStaticDatabase('blocked')} />);
    await screen.findByRole('heading', { name: /Feche as outras abas/ });
    const dbTransfer = fileTransfer();
    expect(fireEvent.dragOver(document.body, { dataTransfer: dbTransfer })).toBe(false);
    expect(dbTransfer.dropEffect).toBe('none');
    expect(fireEvent.drop(document.body, { dataTransfer: dbTransfer })).toBe(false);
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();
    expect(add).not.toHaveBeenCalled();
  });

  it('never touches dragged text on accepting or refusing routes', async () => {
    const { add } = stalledQueue();
    const router = await renderApp('/');

    const text = textTransfer();
    fireEvent.dragEnter(document.body, { dataTransfer: text });
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();
    expect(fireEvent.dragOver(document.body, { dataTransfer: text })).toBe(true);
    expect(text.dropEffect).toBe('move');
    expect(fireEvent.drop(document.body, { dataTransfer: text })).toBe(true);
    expect(add).not.toHaveBeenCalled();

    await act(async () => {
      await router.navigate('/historico');
    });
    const textOnHistory = textTransfer();
    expect(fireEvent.dragOver(document.body, { dataTransfer: textOnHistory })).toBe(true);
    expect(textOnHistory.dropEffect).toBe('move');
    expect(fireEvent.drop(document.body, { dataTransfer: textOnHistory })).toBe(true);
  });

  it('clears the outline when leaving the window, cancelling with Esc, or ending on a child', async () => {
    stalledQueue();
    await renderApp('/');
    const heading = screen.getByRole('heading', { level: 1, name: 'Biblioteca' });
    const transfer = fileTransfer();

    // 1. Moving between elements inside the window (relatedTarget non-null) keeps the outline;
    // leaving the window (relatedTarget null) clears it right away.
    fireEvent.dragOver(heading, { dataTransfer: transfer });
    expect(screen.getByText(IMPORT_LABELS.dropToImport)).toBeInTheDocument();
    dispatchDragLeave(heading, document.body, transfer);
    expect(screen.getByText(IMPORT_LABELS.dropToImport)).toBeInTheDocument();
    dispatchDragLeave(document.body, null, transfer);
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();

    // 2. Cancelling with Esc clears the outline.
    fireEvent.dragOver(document.body, { dataTransfer: transfer });
    expect(screen.getByText(IMPORT_LABELS.dropToImport)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();

    // 3. Ending on a child element (dragend) clears the outline.
    fireEvent.dragOver(heading, { dataTransfer: transfer });
    expect(screen.getByText(IMPORT_LABELS.dropToImport)).toBeInTheDocument();
    fireEvent.dragEnd(heading);
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();
  });

  it('clears the outline when the element under the pointer is removed mid-drag and the drag leaves', async () => {
    stalledQueue();
    await renderApp('/');
    const transfer = fileTransfer();

    // Case A: element leaves the DOM mid-drag, then dragleave reaches window with relatedTarget null.
    const removableA = document.createElement('div');
    document.body.append(removableA);
    fireEvent.dragEnter(removableA, { dataTransfer: transfer });
    fireEvent.dragOver(removableA, { dataTransfer: transfer });
    expect(screen.getByText(IMPORT_LABELS.dropToImport)).toBeInTheDocument();
    removableA.remove();
    dispatchDragLeave(document.body, null, transfer);
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();

    // Case B: element leaves the DOM mid-drag and no dragleave reaches window; idle timeout clears it.
    vi.useFakeTimers();
    const removableB = document.createElement('div');
    document.body.append(removableB);
    fireEvent.dragEnter(removableB, { dataTransfer: transfer });
    fireEvent.dragOver(removableB, { dataTransfer: transfer });
    expect(screen.getByText(IMPORT_LABELS.dropToImport)).toBeInTheDocument();
    removableB.remove();

    act(() => {
      vi.advanceTimersByTime(DRAG_IDLE_MS - 1);
    });
    expect(screen.getByText(IMPORT_LABELS.dropToImport)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();
  });

  it('shows the outline on dragover when the route starts accepting during an active drag', async () => {
    stalledQueue();
    const router = await renderApp('/historico');
    const transfer = fileTransfer();

    // Drag starts on a refusing route: no outline.
    fireEvent.dragEnter(document.body, { dataTransfer: transfer });
    fireEvent.dragOver(document.body, { dataTransfer: transfer });
    expect(screen.queryByText(IMPORT_LABELS.dropToImport)).not.toBeInTheDocument();

    // Route switches to Biblioteca mid-drag without a fresh dragenter: dragover brings up the outline.
    await act(async () => {
      await router.navigate('/');
    });
    fireEvent.dragOver(document.body, { dataTransfer: transfer });
    expect(screen.getByText(IMPORT_LABELS.dropToImport)).toBeInTheDocument();
    expect(transfer.dropEffect).toBe('copy');
  });

  it('guardDocumentFileDrop refuses files in a sub-document and ignores dragged text', () => {
    const subDoc = document.implementation.createHTMLDocument('book');
    const cleanup = guardDocumentFileDrop(subDoc);

    function dispatchDrag(
      type: 'dragover' | 'drop',
      dataTransfer: ReturnType<typeof fileTransfer>,
    ) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
      subDoc.body.dispatchEvent(event);
      return event;
    }

    const transfer = fileTransfer();
    expect(dispatchDrag('dragover', transfer).defaultPrevented).toBe(true);
    expect(transfer.dropEffect).toBe('none');
    expect(dispatchDrag('drop', transfer).defaultPrevented).toBe(true);

    const text = textTransfer();
    expect(dispatchDrag('dragover', text).defaultPrevented).toBe(false);
    expect(text.dropEffect).toBe('move');
    expect(dispatchDrag('drop', text).defaultPrevented).toBe(false);

    cleanup();
    expect(dispatchDrag('dragover', fileTransfer()).defaultPrevented).toBe(false);
  });
});

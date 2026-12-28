import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockViewport, renderApp } from '../../app/test-utils';
import { resetDbForTests } from '../../data/db';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { workFileRepo, workRepo } from '../../data/repos';
import { resetPersistentStorageRequestForTests } from '../../data/storage';
import { createImportQueue, setImportQueueForTests } from './import-queue';
import { createManualWorkerPort } from './test-port';

const SAMPLE_HASH_1 = 'a'.repeat(64);
const SAMPLE_HASH_2 = 'b'.repeat(64);

beforeEach(async () => {
  window.localStorage.clear();
  await resetDbForTests();
  resetPersistentStorageRequestForTests();
  setImportQueueForTests(null);
  mockViewport(true);
});

afterEach(() => {
  setImportQueueForTests(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ImportPage (/importar)', () => {
  it('renders heading Importar and defaults the batch comic selector to HQ', async () => {
    await renderApp('/importar');

    expect(screen.getByRole('heading', { level: 1, name: 'Importar' })).toBeInTheDocument();

    const group = screen.getByRole('radiogroup', {
      name: /Quadrinhos sem tipo nos metadados/i,
    });
    expect(within(group).getByRole('radio', { name: 'HQ' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Mangá' })).not.toBeChecked();

    expect(screen.getByRole('button', { name: 'Selecionar arquivos' })).toBeInTheDocument();
  });

  it('picking files adds them to the queue with PT-BR state labels and reading ProgressBar', async () => {
    const manual = createManualWorkerPort();
    const fileStore = new MemoryFileStore();
    const queue = createImportQueue({
      port: manual.port,
      fileStore,
      ensurePersistentStorage: async () => true,
    });
    setImportQueueForTests(queue);

    await renderApp('/importar');

    const input = screen.getByLabelText('Selecionar arquivos para importar');
    const fileA = new File(['abc'], 'capitulo-01.cbz');
    const fileB = new File(['def'], 'capitulo-02.cbz');

    fireEvent.change(input, { target: { files: [fileA, fileB] } });

    expect(await screen.findByText('capitulo-01.cbz')).toBeInTheDocument();
    expect(screen.getByText('capitulo-02.cbz')).toBeInTheDocument();
    expect(screen.getAllByText('Na fila')).toHaveLength(2);

    // Wait until the coordinator posts the first `inspect` message.
    await vi.waitFor(() => expect(manual.requests).toHaveLength(1));
    const inspectA = manual.requests[0]!;
    expect(inspectA.type).toBe('inspect');

    // Emit reading progress with percent → ProgressBar renders.
    act(() => {
      manual.emit({
        type: 'progress',
        fileId: inspectA.fileId,
        state: 'reading',
        percent: 45,
      });
    });

    expect(screen.getByText('Lendo')).toBeInTheDocument();
    const progressBar = screen.getByRole('progressbar', { name: 'Lendo capitulo-01.cbz' });
    expect(progressBar).toHaveAttribute('aria-valuenow', '45');
    expect(screen.getByText('45%')).toBeInTheDocument();

    // Finish inspect → coordinator posts `store`.
    act(() => {
      manual.emit({
        type: 'inspected',
        fileId: inspectA.fileId,
        format: 'cbz',
        sourceSha256: SAMPLE_HASH_1,
      });
    });

    await vi.waitFor(() => expect(manual.requests).toHaveLength(2));
    const storeA = manual.requests[1]!;
    expect(storeA.type).toBe('store');
    if (storeA.type !== 'store') throw new Error('Expected store request');

    act(() => {
      manual.emit({
        type: 'stored',
        fileId: storeA.fileId,
        storageKey: `files/${storeA.workFileId}.cbz`,
        coverKey: null,
        sha256: SAMPLE_HASH_1,
        sizeBytes: 3,
        pageCount: 10,
        comicInfo: null,
      });
    });

    expect(await screen.findByText('Concluído')).toBeInTheDocument();
    expect(
      screen.queryByRole('progressbar', { name: 'Lendo capitulo-01.cbz' }),
    ).not.toBeInTheDocument();

    // Second file hits an unsupported error → shows `Erro: Formato não suportado`.
    await vi.waitFor(() => expect(manual.requests).toHaveLength(3));
    const inspectB = manual.requests[2]!;
    act(() => {
      manual.emit({
        type: 'error',
        fileId: inspectB.fileId,
        reason: 'unsupported',
        message: 'Formato não suportado',
      });
    });

    expect(await screen.findByText('Erro: Formato não suportado')).toBeInTheDocument();
    // A failed import uses the `danger` pill tone.
    expect(screen.getByText('Erro: Formato não suportado').className).toContain('danger');
    expect(await workRepo.list()).toHaveLength(1);
    expect(await workFileRepo.list()).toHaveLength(1);
  });

  it('uses Mangá when selected and supports drag-and-drop onto the drop zone', async () => {
    const manual = createManualWorkerPort();
    const fileStore = new MemoryFileStore();
    const queue = createImportQueue({
      port: manual.port,
      fileStore,
      ensurePersistentStorage: async () => true,
    });
    setImportQueueForTests(queue);

    await renderApp('/importar');

    fireEvent.click(screen.getByRole('radio', { name: 'Mangá' }));
    expect(screen.getByRole('radio', { name: 'Mangá' })).toBeChecked();

    const dropText = screen.getByText('Arraste arquivos aqui ou escolha do dispositivo');
    const dropZone = dropText.closest('div')!;
    const mangaFile = new File(['manga-bytes'], 'volume_01.cbz');

    fireEvent.dragEnter(dropZone, { dataTransfer: { types: ['Files'], files: [mangaFile] } });
    fireEvent.drop(dropZone, { dataTransfer: { types: ['Files'], files: [mangaFile] } });

    expect(await screen.findByText('volume_01.cbz')).toBeInTheDocument();
    await vi.waitFor(() => expect(manual.requests).toHaveLength(1));

    const inspectReq = manual.requests[0]!;
    act(() => {
      manual.emit({
        type: 'inspected',
        fileId: inspectReq.fileId,
        format: 'cbz',
        sourceSha256: SAMPLE_HASH_2,
      });
    });

    await vi.waitFor(() => expect(manual.requests).toHaveLength(2));
    const storeReq = manual.requests[1]!;
    if (storeReq.type !== 'store') throw new Error('Expected store request');

    act(() => {
      manual.emit({
        type: 'stored',
        fileId: storeReq.fileId,
        storageKey: `files/${storeReq.workFileId}.cbz`,
        coverKey: null,
        sha256: SAMPLE_HASH_2,
        sizeBytes: 11,
        pageCount: 18,
        comicInfo: null,
      });
    });

    expect(await screen.findByText('Concluído')).toBeInTheDocument();
    const [createdWork] = await workRepo.list();
    expect(createdWork?.kind).toBe('manga');
  });

  it('keeps the import running in the singleton queue when navigating away from /importar and back', async () => {
    const manual = createManualWorkerPort();
    const fileStore = new MemoryFileStore();
    const queue = createImportQueue({
      port: manual.port,
      fileStore,
      ensurePersistentStorage: async () => true,
    });
    setImportQueueForTests(queue);

    const router = await renderApp('/importar');
    const input = screen.getByLabelText('Selecionar arquivos para importar');
    fireEvent.change(input, { target: { files: [new File(['xyz'], 'em-segundo-plano.cbz')] } });

    expect(await screen.findByText('em-segundo-plano.cbz')).toBeInTheDocument();
    await vi.waitFor(() => expect(manual.requests).toHaveLength(1));

    // Navigate away to the library while the file is still being processed.
    await act(async () => {
      await router.navigate('/');
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();

    // Worker finishes inspect and store while user is on `/`.
    const inspectReq = manual.requests[0]!;
    act(() => {
      manual.emit({
        type: 'inspected',
        fileId: inspectReq.fileId,
        format: 'cbz',
        sourceSha256: SAMPLE_HASH_1,
      });
    });

    await vi.waitFor(() => expect(manual.requests).toHaveLength(2));
    const storeReq = manual.requests[1]!;
    if (storeReq.type !== 'store') throw new Error('Expected store request');

    act(() => {
      manual.emit({
        type: 'stored',
        fileId: storeReq.fileId,
        storageKey: `files/${storeReq.workFileId}.cbz`,
        coverKey: null,
        sha256: SAMPLE_HASH_1,
        sizeBytes: 3,
        pageCount: 5,
        comicInfo: null,
      });
    });

    await vi.waitFor(async () => expect(await workRepo.list()).toHaveLength(1));

    // Navigate back to `/importar` → completed item is shown.
    await act(async () => {
      await router.navigate('/importar');
    });
    expect(screen.getByText('em-segundo-plano.cbz')).toBeInTheDocument();
    expect(screen.getByText('Concluído')).toBeInTheDocument();
  });
});

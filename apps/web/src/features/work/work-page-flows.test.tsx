import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toSortTitle, type Work, type WorkFile, defaultWorkFields } from '@estante/shared';
import { FEEDBACK_LABELS, WORK_LABELS } from '../../constants/labels';
import { mockViewport, renderApp } from '../../app/test-utils';
import { initAppSettings } from '../../data/app-settings-init';
import { resetDbForTests } from '../../data/db';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { progressRepo, workFileRepo, workRepo } from '../../data/repos';

// Page + real file list + real dialogs (work-page.test.tsx stubs the list): the flows that end
// the current work must never show the not-found state and must replace the history entry.

const NOT_FOUND = 'Obra não encontrada ou removida';
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

let store: MemoryFileStore;
let hashCounter = 1;
let notFoundSeen = false;
let observer: MutationObserver | null = null;

function watchForNotFound(): void {
  notFoundSeen = false;
  observer = new MutationObserver(() => {
    if (document.body.textContent?.includes(NOT_FOUND)) notFoundSeen = true;
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

async function seedWork(
  title: string,
  labels: string[],
): Promise<{ work: Work; files: WorkFile[] }> {
  const work = await workRepo.create({
    title,
    sortTitle: toSortTitle(title),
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
  const files: WorkFile[] = [];
  for (const [index, label] of labels.entries()) {
    const hash = (hashCounter++).toString(16).padStart(64, '0');
    const storageKey = `files/${work.id}-${index}.cbz`;
    await store.put(storageKey, new Blob([new Uint8Array(512)]));
    files.push(
      await workFileRepo.create({
        workId: work.id,
        fileName: `obra-${index + 1}.cbz`,
        format: 'cbz',
        originalFormat: 'cbz',
        sizeBytes: 512,
        sourceSha256: hash,
        sha256: hash,
        storageKey,
        coverKey: null,
        label,
        title: null,
        number: index + 1,
        volume: null,
        sortIndex: index + 1,
        pageCount: 10,
        importedAt: new Date(2026, 0, 1 + index).toISOString(),
      }),
    );
  }
  return { work, files };
}

function openRowMenuItem(label: string, item: string): void {
  fireEvent.click(screen.getByRole('button', { name: `Mais opções de ${label}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
}

beforeEach(async () => {
  hashCounter = 1;
  window.localStorage.clear();
  await resetDbForTests();
  await initAppSettings();
  store = new MemoryFileStore();
  setFileStore(store);
  mockViewport(true);
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  observer?.disconnect();
  observer = null;
  cleanup();
  vi.restoreAllMocks();
  setFileStore(null);
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

describe('WorkPage flows through the real file list', () => {
  it('deleting the last file from its row menu ends on / with "Obra removida" and frees space', async () => {
    const { work } = await seedWork('Volume Único', ['Vol. 1']);
    const router = await renderApp(`/obra/${work.id}`);
    await screen.findByRole('heading', { level: 1, name: 'Volume Único' });
    watchForNotFound();

    openRowMenuItem('Vol. 1', 'Excluir arquivo');
    const dialog = screen.getByRole('dialog', { name: 'Excluir arquivo' });
    expect(
      within(dialog).getByText('Excluir “Vol. 1”? O arquivo será apagado deste aparelho.'),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(router.state.historyAction).toBe('REPLACE');
    expect(await screen.findByText('Obra removida')).toBeInTheDocument();
    expect(notFoundSeen).toBe(false);
    expect((await store.usage()).usedBytes).toBe(0);
  });

  it('moving every file through "Mover para obra…" lands on the target with its progress', async () => {
    const { work: source, files } = await seedWork('Obra Origem', ['Cap. 1', 'Cap. 2']);
    const { work: target } = await seedWork('Obra Destino', ['Cap. 3']);
    await progressRepo.markRead([files[0]!.id]);

    const router = await renderApp(`/obra/${source.id}`);
    await screen.findByRole('heading', { level: 1, name: 'Obra Origem' });
    watchForNotFound();

    fireEvent.click(screen.getByRole('button', { name: 'Selecionar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar todos' }));
    const bar = screen.getByTestId('selection-bar');
    expect(within(bar).getByRole('button', { name: 'Separar' })).toBeDisabled();
    fireEvent.click(within(bar).getByRole('button', { name: 'Mover para obra…' }));

    const dialog = await screen.findByRole('dialog', { name: 'Mover para obra' });
    fireEvent.click(await within(dialog).findByRole('radio', { name: /Obra Destino/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mover' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/obra/${target.id}`);
    });
    expect(router.state.historyAction).toBe('REPLACE');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Obra Destino' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Arquivos movidos para “Obra Destino”')).toBeInTheDocument();
    // The moved files' progress came along: Cap. 1 is still read on the target.
    await waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(3);
    });
    expect(screen.getAllByRole('img', { name: 'Lido' })).toHaveLength(1);
    expect(notFoundSeen).toBe(false);
  });

  it('keeps the move dialog usable after a failure and retries moving all files without not-found flash', async () => {
    const { work: source } = await seedWork('Obra Origem', ['Cap. 1']);
    const { work: target } = await seedWork('Obra Destino', ['Cap. 2']);
    const spy = vi.spyOn(workRepo, 'moveFilesToWork').mockRejectedValueOnce(new Error('tx failed'));

    const router = await renderApp(`/obra/${source.id}`);
    await screen.findByRole('heading', { level: 1, name: 'Obra Origem' });
    watchForNotFound();

    openRowMenuItem('Cap. 1', 'Mover para obra…');
    const dialog = await screen.findByRole('dialog', { name: 'Mover para obra' });
    fireEvent.click(await within(dialog).findByRole('radio', { name: /Obra Destino/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mover' }));

    expect(await screen.findByText(FEEDBACK_LABELS.moveFilesFailed)).toBeInTheDocument();
    // Dialog remains open and usable alongside the error toast.
    expect(screen.getByRole('dialog', { name: 'Mover para obra' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Mover' })).not.toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/obra/${target.id}`);
    });
    expect(router.state.historyAction).toBe('REPLACE');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Obra Destino' }),
    ).toBeInTheDocument();
    expect(await screen.findByText(WORK_LABELS.filesMoved('Obra Destino'))).toBeInTheDocument();
    expect(notFoundSeen).toBe(false);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('makes no fetch calls when opening a work, scrolling and typing in the chapter search', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const { work } = await seedWork('Crônicas da Neblina', ['Cap. 1', 'Cap. 2', 'Cap. 3']);
    await renderApp(`/obra/${work.id}`);
    await screen.findByRole('heading', { level: 1, name: 'Crônicas da Neblina' });

    fireEvent.scroll(window, { target: { scrollY: 300 } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Capítulo nº' }), {
      target: { value: '2' },
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(fetchSpy).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });
});

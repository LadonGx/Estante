import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockViewport, renderApp } from '../../app/test-utils';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { initAppSettings } from '../../data/app-settings-init';
import { resetDbForTests } from '../../data/db';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { appSettingsRepo } from '../../data/repos';
import { resetAppSettingsCacheForTests } from '../../data/repos/app-settings-repo';
import { createImportQueue, setImportQueueForTests } from '../import/import-queue';

/** A real queue whose worker never answers: the first file stays in progress. */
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

function dragData(files: File[]) {
  return { types: ['Files'], files, dropEffect: 'none' };
}

async function renderEmptyLibrary(): Promise<HTMLElement> {
  await renderApp('/');
  return screen.findByTestId('library-drop-area');
}

beforeEach(async () => {
  window.localStorage.clear();
  await resetDbForTests();
  await initAppSettings();
  setFileStore(new MemoryFileStore());
  mockViewport(true);
});

afterEach(() => {
  setImportQueueForTests(null);
  setFileStore(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Empty library', () => {
  it('asks for dropped files on wide screens and for chosen files on phones', async () => {
    stalledQueue();
    await renderEmptyLibrary();
    expect(screen.getByText(/^Solte aqui seus quadrinhos/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Escolher arquivos' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'HQ' })).toBeChecked();
  });

  it('asks a phone to choose the files', async () => {
    mockViewport(false);
    stalledQueue();
    await renderEmptyLibrary();
    expect(screen.getByText(/^Escolha seus quadrinhos/)).toBeInTheDocument();
  });

  it('adds dropped files with the kind chosen here to a queue that is already running', async () => {
    const { queue, add } = stalledQueue();
    queue.add([comic('primeiro.cbz')], 'comic');
    const running = queue.getSnapshot()[0];
    add.mockClear();

    const area = await renderEmptyLibrary();
    fireEvent.click(screen.getByRole('radio', { name: 'Mangá' }));
    const dropped = comic('segundo.cbz');
    fireEvent.drop(area, { dataTransfer: dragData([dropped]) });

    expect(add).toHaveBeenCalledExactlyOnceWith([dropped], 'manga');
    expect(queue.getSnapshot()).toHaveLength(2);
    expect(queue.getSnapshot()[0]).toEqual(running);
    // The choice is saved.
    await waitFor(async () =>
      expect((await appSettingsRepo.get())?.defaultComicKind).toBe('manga'),
    );
  });

  it('adds the files picked with the button', async () => {
    const { add } = stalledQueue();
    const area = await renderEmptyLibrary();
    const input = area.querySelector<HTMLInputElement>('input[type="file"]')!;
    const click = vi.spyOn(input, 'click');

    fireEvent.click(screen.getByRole('button', { name: 'Escolher arquivos' }));
    expect(click).toHaveBeenCalled();
    const picked = comic('escolhido.cbz');
    fireEvent.change(input, { target: { files: [picked] } });

    expect(add).toHaveBeenCalledExactlyOnceWith([picked], 'comic');
  });

  it('accepts a file dropped anywhere on the window and leaves dragged text untouched', async () => {
    const { add } = stalledQueue();
    await renderEmptyLibrary();
    const dropped = comic('fora.cbz');
    const outside = dragData([dropped]);

    // `fireEvent` returns false when the default action was prevented.
    expect(fireEvent.dragOver(document.body, { dataTransfer: outside })).toBe(false);
    expect(outside.dropEffect).toBe('copy');
    expect(fireEvent.drop(document.body, { dataTransfer: outside })).toBe(false);
    expect(add).toHaveBeenCalledExactlyOnceWith([dropped], 'comic');
    // Dragged text keeps its usual behavior.
    expect(fireEvent.dragOver(document.body, { dataTransfer: { types: ['text/plain'] } })).toBe(
      true,
    );
  });

  it('still has the chosen kind after a reload', async () => {
    stalledQueue();
    await appSettingsRepo.update({ defaultComicKind: 'manga' });
    resetAppSettingsCacheForTests();

    await renderEmptyLibrary();

    expect(screen.getByRole('radio', { name: 'Mangá' })).toBeChecked();
  });

  it('uses the chosen kind even when saving it failed, and saves it on retry', async () => {
    const { add } = stalledQueue();
    const area = await renderEmptyLibrary();
    const update = vi
      .spyOn(appSettingsRepo, 'update')
      .mockRejectedValueOnce(new Error('tx failed'));

    fireEvent.click(screen.getByRole('radio', { name: 'Mangá' }));
    expect(await screen.findByText(FEEDBACK_LABELS.comicKindFailed)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Mangá' })).toBeChecked();

    const dropped = comic('tres.cbz');
    act(() => {
      fireEvent.drop(area, { dataTransfer: dragData([dropped]) });
    });
    expect(add).toHaveBeenCalledExactlyOnceWith([dropped], 'manga');

    update.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () =>
      expect((await appSettingsRepo.get())?.defaultComicKind).toBe('manga'),
    );
    expect(screen.queryByText(FEEDBACK_LABELS.comicKindFailed)).not.toBeInTheDocument();
  });
});

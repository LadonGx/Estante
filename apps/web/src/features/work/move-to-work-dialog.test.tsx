import type { ReactElement } from 'react';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toSortTitle, type Work, type WorkKind } from '@estante/shared';
import { FEEDBACK_LABELS, LOADING_LABELS, MOVE_LABELS } from '../../constants/labels';
import { resetDbForTests } from '../../data/db';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { workRepo } from '../../data/repos';
import { workInput } from '../../data/repos/test-fixtures';
import { ToastProvider } from '../../ui';
import { resetCoverUrlCacheForTests } from '../covers/use-cover-url';
import { MoveToWorkDialog } from './move-to-work-dialog';

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

// A busy machine takes longer than the default second to load and draw the list.
configure({ asyncUtilTimeout: 4000 });

/**
 * The list left on screen by a load. The skeleton of a slow load can still replace a list just
 * drawn (its 200 ms timer fires before the effects that cancel it), and the list is mounted again
 * when the skeleton leaves: only a list that outlives those effects is the final one.
 */
async function findList(): Promise<HTMLElement> {
  const list = { name: MOVE_LABELS.title };
  await screen.findByRole('radiogroup', list);
  // Turns of the event loop, not a delay: by the end the timer was cancelled or drew the skeleton.
  for (let turn = 0; turn < 2; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve));
    });
  }
  return screen.findByRole('radiogroup', list);
}

function renderWithToast(ui: ReactElement): ReturnType<typeof render> {
  return render(<ToastProvider>{ui}</ToastProvider>);
}

beforeEach(async () => {
  vi.useRealTimers();
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  await resetDbForTests();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

async function seedWork(title: string, kind: WorkKind = 'comic'): Promise<Work> {
  return workRepo.create(
    workInput({
      title,
      sortTitle: toSortTitle(title),
      kind,
    }),
  );
}

describe('MoveToWorkDialog', () => {
  it('loads other works once, sorted, with singular kind labels and accent-insensitive search', async () => {
    const current = await seedWork('Obra Atual', 'manga');
    await seedWork('Árvore do Vento', 'book');
    const aco = await seedWork('Bruma de Aço', 'manga');
    await seedWork('Zebra', 'document');
    const listSpy = vi.spyOn(workRepo, 'list');
    const onConfirm = vi.fn();
    const onClose = vi.fn();

    renderWithToast(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={onClose} onConfirm={onConfirm} />,
    );

    const group = await findList();
    const options = within(group).getAllByRole('radio');

    expect(listSpy).toHaveBeenCalledTimes(1);
    expect(options).toHaveLength(3);
    expect(within(options[0]!).getByText('Árvore do Vento')).toBeInTheDocument();
    expect(within(options[0]!).getByText('Livro')).toBeInTheDocument();
    expect(within(options[1]!).getByText('Bruma de Aço')).toBeInTheDocument();
    expect(within(options[1]!).getByText('Mangá')).toBeInTheDocument();
    expect(within(options[2]!).getByText('Zebra')).toBeInTheDocument();
    expect(within(options[2]!).getByText('Documento')).toBeInTheDocument();
    expect(screen.queryByText('Obra Atual')).not.toBeInTheDocument();

    const search = screen.getByRole('searchbox', { name: 'Buscar obra' });
    fireEvent.change(search, { target: { value: 'arvore' } });
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: /Árvore do Vento/ })).toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'ACO' } });
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: /Bruma de Aço/ })).toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'nada disso' } });
    expect(screen.getByText('Nenhuma obra encontrada')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mover' })).toBeDisabled();

    fireEvent.change(search, { target: { value: '' } });
    const moveButton = screen.getByRole('button', { name: 'Mover' });
    expect(moveButton).toBeDisabled();

    fireEvent.click(screen.getByRole('radio', { name: /Bruma de Aço/ }));
    expect(screen.getByRole('radio', { name: /Bruma de Aço/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(moveButton).toBeEnabled();

    fireEvent.click(moveButton);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ id: aco.id, title: 'Bruma de Aço' }),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('loads the list once per opening and is not live while open', async () => {
    const current = await seedWork('Obra Atual');
    await seedWork('Primeira Obra', 'book');
    const listSpy = vi.spyOn(workRepo, 'list');
    const props = {
      currentWorkId: current.id,
      onClose: vi.fn(),
      onConfirm: vi.fn(),
    };

    const { rerender } = renderWithToast(<MoveToWorkDialog open {...props} />);

    const group = await findList();
    expect(within(group).getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: /Primeira Obra/ })).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(1);

    await seedWork('Criada Depois', 'comic');
    expect(screen.queryByText('Criada Depois')).not.toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(1);

    rerender(
      <ToastProvider>
        <MoveToWorkDialog open={false} {...props} />
      </ToastProvider>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <ToastProvider>
        <MoveToWorkDialog open {...props} />
      </ToastProvider>,
    );
    await findList();
    expect(screen.getByText('Criada Depois')).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });

  it('shows the empty message when there is no other work and closes from Cancelar', async () => {
    const current = await seedWork('Obra Atual');
    const onClose = vi.fn();

    renderWithToast(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={onClose} onConfirm={vi.fn()} />,
    );

    expect(await screen.findByText('Nenhuma outra obra na biblioteca')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByText('Obra Atual')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mover' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('supports roving focus and arrow, Home and End selection in the radio group', async () => {
    const current = await seedWork('Obra Atual');
    await seedWork('Alfa', 'book');
    await seedWork('Beta', 'comic');
    await seedWork('Gama', 'manga');

    renderWithToast(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );

    const group = await findList();
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0]).toHaveAttribute('tabindex', '0');
    expect(radios[1]).toHaveAttribute('tabindex', '-1');

    radios[0]!.focus();
    fireEvent.keyDown(radios[0]!, { key: 'ArrowDown' });
    expect(screen.getAllByRole('radio')[1]).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(screen.getAllByRole('radio')[1]);
    expect(screen.getAllByRole('radio')[1]).toHaveAttribute('tabindex', '0');
    expect(screen.getAllByRole('radio')[0]).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(screen.getAllByRole('radio')[1]!, { key: 'ArrowUp' });
    expect(screen.getAllByRole('radio')[0]).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(screen.getAllByRole('radio')[0]);

    fireEvent.keyDown(screen.getAllByRole('radio')[0]!, { key: 'End' });
    expect(screen.getAllByRole('radio')[2]).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(screen.getAllByRole('radio')[2]);

    fireEvent.keyDown(screen.getAllByRole('radio')[2]!, { key: 'Home' });
    expect(screen.getAllByRole('radio')[0]).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(screen.getAllByRole('radio')[0]);
  });

  it('requires the chosen work to stay visible in the filtered results', async () => {
    const current = await seedWork('Obra Atual');
    await seedWork('Alfa', 'book');
    await seedWork('Beta', 'comic');

    renderWithToast(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );

    await findList();
    const search = screen.getByRole('searchbox', { name: 'Buscar obra' });

    fireEvent.click(screen.getByRole('radio', { name: /Beta/ }));
    expect(screen.getByRole('button', { name: 'Mover' })).toBeEnabled();

    fireEvent.change(search, { target: { value: 'alfa' } });
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Mover' })).toBeDisabled();

    fireEvent.click(screen.getByRole('radio', { name: /Alfa/ }));
    expect(screen.getByRole('button', { name: 'Mover' })).toBeEnabled();
  });

  it('marks Mover as busy without disabling it and ignores repeated clicks while confirming', async () => {
    const current = await seedWork('Obra Atual');
    await seedWork('Alfa', 'book');
    const onConfirm = vi.fn();

    renderWithToast(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={onConfirm} />,
    );

    await findList();
    fireEvent.click(screen.getByRole('radio', { name: /Alfa/ }));
    const moveButton = screen.getByRole('button', { name: 'Mover' });
    fireEvent.click(moveButton);

    await waitFor(() => expect(moveButton).toHaveAttribute('aria-busy', 'true'));
    expect(moveButton).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    expect(screen.getByRole('searchbox', { name: 'Buscar obra' })).toBeDisabled();

    fireEvent.click(moveButton);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('keeps the search box usable at once, shows no skeleton at 100 ms, and shows skeleton past 200 ms', async () => {
    const current = await seedWork('Obra Atual');
    const target = await seedWork('Alvorada', 'book');

    let resolveList: ((works: Work[]) => void) | null = null;
    vi.spyOn(workRepo, 'list').mockImplementation(
      () =>
        new Promise<Work[]>((resolve) => {
          resolveList = resolve;
        }),
    );

    vi.useFakeTimers();
    renderWithToast(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );

    const search = screen.getByRole('searchbox', { name: MOVE_LABELS.search });
    expect(search).toBeEnabled();
    fireEvent.change(search, { target: { value: 'alvor' } });
    expect(search).toHaveValue('alvor');

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByRole('status')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(800);
    });
    expect(screen.getByRole('status')).toHaveTextContent(LOADING_LABELS.works);
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();

    await act(async () => {
      resolveList?.([current, target]);
      await Promise.resolve();
    });

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(screen.getByRole('radio', { name: /Alvorada/ })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('does not flash a skeleton when loading finishes within 100 ms', async () => {
    const current = await seedWork('Obra Atual');
    const target = await seedWork('Alvorada', 'book');

    let resolveList: ((works: Work[]) => void) | null = null;
    vi.spyOn(workRepo, 'list').mockImplementation(
      () =>
        new Promise<Work[]>((resolve) => {
          resolveList = resolve;
        }),
    );

    vi.useFakeTimers();
    renderWithToast(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await act(async () => {
      resolveList?.([current, target]);
      await Promise.resolve();
    });

    expect(screen.getByRole('radio', { name: /Alvorada/ })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows loadWorksFailed with retry instead of the empty message when workRepo.list rejects', async () => {
    const current = await seedWork('Obra Atual');
    await seedWork('Alvorada', 'book');
    const listSpy = vi.spyOn(workRepo, 'list').mockRejectedValueOnce(new Error('idb failed'));

    renderWithToast(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );

    expect(await screen.findByText(FEEDBACK_LABELS.loadWorksFailed)).toBeInTheDocument();
    expect(screen.queryByText(MOVE_LABELS.empty)).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await findList();
    expect(screen.getByRole('radio', { name: /Alvorada/ })).toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_LABELS.loadWorksFailed)).not.toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(2);
  });

  it('retries workRepo.list safely even after the dialog closes', async () => {
    const current = await seedWork('Obra Atual');
    await seedWork('Alvorada', 'book');
    const listSpy = vi.spyOn(workRepo, 'list').mockRejectedValueOnce(new Error('idb failed'));

    const { rerender } = renderWithToast(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );

    expect(await screen.findByText(FEEDBACK_LABELS.loadWorksFailed)).toBeInTheDocument();

    rerender(
      <ToastProvider>
        <div>Outra tela</div>
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(() => {
      expect(screen.queryByText(FEEDBACK_LABELS.loadWorksFailed)).not.toBeInTheDocument();
    });
    expect(listSpy).toHaveBeenCalledTimes(2);
  });

  it('shows the custom cover when set, and the file cover when not', async () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const store = new MemoryFileStore();
    await store.put('covers/file-cover', new Blob(['file'], { type: 'image/webp' }));
    await store.put('covers/work-custom', new Blob(['custom'], { type: 'image/webp' }));
    setFileStore(store);
    URL.createObjectURL = vi.fn((blob: Blob) =>
      blob instanceof File ? `blob:${blob.name}` : 'blob:unknown',
    );
    URL.revokeObjectURL = vi.fn();

    try {
      const current = await seedWork('Obra Atual');
      await workRepo.create(
        workInput({
          title: 'Alfa Personalizada',
          sortTitle: toSortTitle('Alfa Personalizada'),
          coverKey: 'covers/file-cover',
          customCoverKey: 'covers/work-custom',
        }),
      );
      await workRepo.create(
        workInput({
          title: 'Beta Arquivo',
          sortTitle: toSortTitle('Beta Arquivo'),
          coverKey: 'covers/file-cover',
          customCoverKey: null,
        }),
      );

      renderWithToast(
        <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={vi.fn()} />,
      );

      await findList();
      const customOption = screen.getByRole('radio', { name: /Alfa Personalizada/ });
      const fileOption = screen.getByRole('radio', { name: /Beta Arquivo/ });

      await waitFor(() => {
        expect(customOption.querySelector('img')).toHaveAttribute('src', 'blob:work-custom');
        expect(fileOption.querySelector('img')).toHaveAttribute('src', 'blob:file-cover');
      });
    } finally {
      resetCoverUrlCacheForTests();
      setFileStore(null);
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });
});

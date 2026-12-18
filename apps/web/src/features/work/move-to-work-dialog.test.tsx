import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toSortTitle, type Work, type WorkKind } from '@estante/shared';
import { resetDbForTests } from '../../data/db';
import { workRepo } from '../../data/repos';
import { workInput } from '../../data/repos/test-fixtures';
import { MoveToWorkDialog } from './move-to-work-dialog';

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(async () => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  await resetDbForTests();
});

afterEach(() => {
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

    render(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={onClose} onConfirm={onConfirm} />,
    );

    const group = await screen.findByRole('radiogroup', { name: 'Mover para obra' });
    const options = within(group).getAllByRole('radio');

    expect(listSpy).toHaveBeenCalledTimes(1);
    expect(options).toHaveLength(3);
    expect(within(options[0]!).getByText('Árvore do Vento')).toBeInTheDocument();
    expect(within(options[0]!).getByText('Livro')).toBeInTheDocument();
    expect(within(options[1]!).getByText('Bruma de Aço')).toBeInTheDocument();
    expect(within(options[1]!).getByText('Mangá')).toBeInTheDocument();
    expect(within(options[2]!).getByText('Zebra')).toBeInTheDocument();
    expect(within(options[2]!).getByText('PDF')).toBeInTheDocument();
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

    const { rerender } = render(<MoveToWorkDialog open {...props} />);

    const group = await screen.findByRole('radiogroup', { name: 'Mover para obra' });
    expect(within(group).getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: /Primeira Obra/ })).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(1);

    await seedWork('Criada Depois', 'comic');
    expect(screen.queryByText('Criada Depois')).not.toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(1);

    rerender(<MoveToWorkDialog open={false} {...props} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(<MoveToWorkDialog open {...props} />);
    await screen.findByText('Criada Depois');
    expect(listSpy).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });

  it('shows the empty message when there is no other work and closes from Cancelar', async () => {
    const current = await seedWork('Obra Atual');
    const onClose = vi.fn();

    render(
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

    render(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );

    const group = await screen.findByRole('radiogroup', { name: 'Mover para obra' });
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

    render(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );

    await screen.findByRole('radiogroup', { name: 'Mover para obra' });
    const search = screen.getByRole('searchbox', { name: 'Buscar obra' });

    fireEvent.click(screen.getByRole('radio', { name: /Beta/ }));
    expect(screen.getByRole('button', { name: 'Mover' })).toBeEnabled();

    fireEvent.change(search, { target: { value: 'alfa' } });
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Mover' })).toBeDisabled();

    fireEvent.click(screen.getByRole('radio', { name: /Alfa/ }));
    expect(screen.getByRole('button', { name: 'Mover' })).toBeEnabled();
  });

  it('disables footer actions while the parent resolves the confirm', async () => {
    const current = await seedWork('Obra Atual');
    await seedWork('Alfa', 'book');

    render(
      <MoveToWorkDialog open currentWorkId={current.id} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );

    await screen.findByRole('radiogroup', { name: 'Mover para obra' });
    fireEvent.click(screen.getByRole('radio', { name: /Alfa/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mover' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Mover' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    expect(screen.getByRole('searchbox', { name: 'Buscar obra' })).toBeDisabled();
  });
});

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDeleteDialog } from './confirm-delete-dialog';

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

describe('ConfirmDeleteDialog', () => {
  it('shows the message and calls onConfirm / onClose from its buttons', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <ConfirmDeleteDialog
        open
        title="Excluir obra"
        message="Excluir “Obra de Teste”? Os arquivos serão apagados deste aparelho."
        confirmLabel="Excluir"
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Excluir obra' });
    expect(
      screen.getByText('Excluir “Obra de Teste”? Os arquivos serão apagados deste aparelho.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('marks the confirm button busy without disabling it and ignores clicks and close requests', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <ConfirmDeleteDialog
        open
        title="Excluir arquivo"
        message="Excluir “Cap. 1”? O arquivo será apagado deste aparelho."
        confirmLabel="Excluir"
        busy
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );

    const confirmButton = screen.getByRole('button', { name: 'Excluir' });
    expect(confirmButton).toHaveAttribute('aria-busy', 'true');
    expect(confirmButton).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();

    fireEvent.click(confirmButton);
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Excluir arquivo' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('renders nothing interactive while closed', () => {
    render(
      <ConfirmDeleteDialog
        open={false}
        title="Excluir obra"
        message="Mensagem"
        confirmLabel="Excluir"
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument();
  });
});

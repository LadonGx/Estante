import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from './dialog';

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

describe('Dialog', () => {
  it('renders its title, labels the dialog by it, and calls onClose on cancel and Escape', () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Confirmar remoção">
        <p>Deseja remover este item?</p>
      </Dialog>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Confirmar remoção' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('Deseja remover este item?')).toBeInTheDocument();

    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('calls onClose on backdrop click and returns focus to the previously focused element', () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Abrir diálogo
          </button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Detalhes">
            <p>Conteúdo</p>
          </Dialog>
        </div>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Abrir diálogo' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Detalhes' });
    fireEvent.click(dialog);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});

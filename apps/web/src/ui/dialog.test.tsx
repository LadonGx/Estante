import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from './dialog';
import { Sheet } from './sheet';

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

  it('closes only the top dialog on Escape and cancel when a child dialog is nested in React', async () => {
    const closeParent = vi.fn();
    const closeChild = vi.fn();

    function Nested({ childOpen }: { childOpen: boolean }) {
      return (
        <Sheet open onClose={closeParent} title="Opções">
          <Dialog open={childOpen} onClose={closeChild} title="Confirmar">
            <p>Conteúdo</p>
          </Dialog>
        </Sheet>
      );
    }

    const { rerender } = render(<Nested childOpen={false} />);
    // Open the child after the parent is already on the modal stack, as happens in real use.
    rerender(<Nested childOpen />);

    const child = screen.getByRole('dialog', { name: 'Confirmar' });
    fireEvent.keyDown(child, { key: 'Escape' });
    expect(closeChild).toHaveBeenCalledTimes(1);
    expect(closeParent).not.toHaveBeenCalled();

    // Flush the microtask that resets escapeHandledRef before testing native cancel.
    await Promise.resolve();
    const cancelEvent = new Event('cancel', { cancelable: true });
    fireEvent(child, cancelEvent);
    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(closeChild).toHaveBeenCalledTimes(2);
    expect(closeParent).not.toHaveBeenCalled();
  });

  it('ignores Escape and cancel on a lower dialog while another modal is on top, then closes it once on top', () => {
    function Stacked() {
      const [sheetOpen, setSheetOpen] = useState(true);
      const [dialogOpen, setDialogOpen] = useState(true);
      return (
        <>
          <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Folha">
            <p>Fundo</p>
          </Sheet>
          <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Topo">
            <p>Frente</p>
          </Dialog>
        </>
      );
    }

    render(<Stacked />);
    const sheet = screen.getByRole('dialog', { name: 'Folha' });
    const dialog = screen.getByRole('dialog', { name: 'Topo' });

    fireEvent.keyDown(sheet, { key: 'Escape' });
    const lowerCancel = new Event('cancel', { cancelable: true });
    fireEvent(sheet, lowerCancel);
    expect(lowerCancel.defaultPrevented).toBe(true);
    expect(screen.getByRole('dialog', { name: 'Folha' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Topo' })).toBeInTheDocument();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Topo' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Folha' })).toBeInTheDocument();

    fireEvent.keyDown(sheet, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Folha' })).not.toBeInTheDocument();
  });
});

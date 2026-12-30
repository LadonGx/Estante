import { StrictMode, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from './dialog';
import { isFullscreenEscape } from './index';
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
  Reflect.deleteProperty(document, 'fullscreenElement');
  vi.restoreAllMocks();
});

/**
 * A clock the test moves. It starts before the page did, so that the change it records is long past
 * for the tests that follow.
 */
function fakeClock(): { advance: (ms: number) => void } {
  let now = -100_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  return {
    advance(ms) {
      now += ms;
    },
  };
}

function setFullscreen(on: boolean): void {
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => (on ? document.documentElement : null),
  });
  document.dispatchEvent(new Event('fullscreenchange'));
}

/** What a browser does when it closes a dialog by itself. */
function closeNatively(dialog: HTMLElement): void {
  dialog.removeAttribute('open');
  fireEvent(dialog, new Event('close'));
}

function pressEscape(dialog: HTMLElement): { key: boolean; cancel: boolean } {
  const key = fireEvent.keyDown(dialog, { key: 'Escape' });
  const cancel = fireEvent(dialog, new Event('cancel', { cancelable: true }));
  return { key, cancel };
}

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

  it('closes only the dialog that the browser closed, when one is nested in another', () => {
    const closeParent = vi.fn();
    const closeChild = vi.fn();
    render(
      <Sheet open onClose={closeParent} title="Opções">
        <Dialog open onClose={closeChild} title="Confirmar">
          <p>Conteúdo</p>
        </Dialog>
      </Sheet>,
    );

    closeNatively(screen.getByRole('dialog', { name: 'Confirmar' }));

    expect(closeChild).toHaveBeenCalledTimes(1);
    expect(closeParent).not.toHaveBeenCalled();
  });

  it('keeps Escape from the window listeners, in full screen or not', () => {
    const clock = fakeClock();
    const listener = vi.fn();
    window.addEventListener('keydown', listener);
    render(
      <Dialog open onClose={() => {}} title="Detalhes">
        <button type="button">Item</button>
      </Dialog>,
    );

    fireEvent.keyDown(screen.getByRole('button', { name: 'Item' }), { key: 'Escape' });
    setFullscreen(true);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Item' }), { key: 'Escape' });
    expect(listener).not.toHaveBeenCalled();

    window.removeEventListener('keydown', listener);
    clock.advance(1000);
  });
});

describe.each([
  ['Dialog', Dialog],
  ['Sheet', Sheet],
])('%s: Esc in full screen', (_name, Modal) => {
  function renderModal() {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Obra inventada">
        <p>Corpo</p>
      </Modal>,
    );
    return { onClose, dialog: screen.getByRole('dialog', { name: 'Obra inventada' }) };
  }

  it('does not close on Escape or cancel, and prevents the native close', () => {
    const clock = fakeClock();
    const { onClose, dialog } = renderModal();
    setFullscreen(true);
    clock.advance(1000);

    expect(pressEscape(dialog)).toEqual({ key: false, cancel: false });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('still closes with the button and the backdrop', () => {
    const clock = fakeClock();
    const { onClose, dialog } = renderModal();
    setFullscreen(true);

    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
    clock.advance(1000);
  });

  it('ignores the press that left full screen and closes on the next one', () => {
    const clock = fakeClock();
    const { onClose, dialog } = renderModal();
    setFullscreen(true);
    clock.advance(1000);
    setFullscreen(false);

    clock.advance(300);
    expect(isFullscreenEscape()).toBe(true);
    expect(pressEscape(dialog)).toEqual({ key: false, cancel: false });
    expect(onClose).not.toHaveBeenCalled();

    clock.advance(1);
    expect(isFullscreenEscape()).toBe(false);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('tells React when the browser closes it by itself', () => {
    const { onClose, dialog } = renderModal();

    closeNatively(dialog);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens again when the browser closes it by itself in full screen', () => {
    const clock = fakeClock();
    const { onClose, dialog } = renderModal();
    setFullscreen(true);

    closeNatively(dialog);

    expect(onClose).not.toHaveBeenCalled();
    expect(dialog).toHaveAttribute('open');
    clock.advance(1000);
  });

  it('ignores the close event of its own cleanup', () => {
    const onClose = vi.fn();
    const modal = (open: boolean) => (
      <StrictMode>
        <Modal open={open} onClose={onClose} title="Obra inventada">
          <p>Corpo</p>
        </Modal>
      </StrictMode>
    );
    const { rerender } = render(modal(true));
    const dialog = screen.getByRole('dialog', { name: 'Obra inventada' });

    // Late event of the `close()` between the two effect runs of StrictMode.
    fireEvent(dialog, new Event('close'));
    rerender(modal(false));
    fireEvent(dialog, new Event('close'));

    expect(onClose).not.toHaveBeenCalled();
  });
});

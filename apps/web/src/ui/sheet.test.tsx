import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Dialog } from './dialog';
import { Sheet } from './sheet';
import { ToastProvider, useToast } from './toast';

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

function Screen({ modal }: { modal: 'sheet' | 'dialog' }) {
  const [open, setOpen] = useState(false);
  const { show } = useToast();
  const Modal = modal === 'sheet' ? Sheet : Dialog;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <button type="button" onClick={() => show({ tone: 'error', message: 'Falhou' })}>
        Avisar
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Obra inventada">
        <button type="button">Item</button>
      </Modal>
    </>
  );
}

function renderScreen(modal: 'sheet' | 'dialog') {
  render(
    <ToastProvider>
      <Screen modal={modal} />
    </ToastProvider>,
  );
  const trigger = screen.getByRole('button', { name: 'Abrir' });
  trigger.focus();
  fireEvent.click(trigger);
  return { trigger, modal: screen.getByRole('dialog', { name: 'Obra inventada' }) };
}

const toasts = () => screen.getByRole('region', { name: 'Notificações' });

describe('Sheet', () => {
  it('shows the title, the subtitle and the media', () => {
    render(
      <Sheet
        open
        onClose={() => {}}
        title="Obra inventada"
        subtitle="Autora inventada"
        media={<span data-testid="cover" />}
      >
        Corpo
      </Sheet>,
    );

    const sheet = screen.getByRole('dialog', { name: 'Obra inventada' });
    expect(within(sheet).getByText('Autora inventada')).toBeInTheDocument();
    expect(within(sheet).getByTestId('cover')).toBeInTheDocument();
    expect(sheet).toHaveAttribute('open');
  });

  it.each([
    ['Esc', (sheet: HTMLElement) => fireEvent.keyDown(sheet, { key: 'Escape' })],
    ['the backdrop', (sheet: HTMLElement) => fireEvent.click(sheet)],
    ['the close button', () => fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))],
  ])('closes with %s and returns the focus to the trigger', (_way, close) => {
    const { trigger, modal } = renderScreen('sheet');
    screen.getByRole('button', { name: 'Item' }).focus();

    close(modal);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('does not close on a click inside', () => {
    renderScreen('sheet');
    fireEvent.click(screen.getByRole('button', { name: 'Item' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('takes the toasts to the top of the window while it is open', () => {
    const { modal } = renderScreen('sheet');
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Avisar', hidden: true }));
    });

    expect(modal).toContainElement(toasts());
    expect(toasts()).toHaveAttribute('data-over-sheet', 'true');

    fireEvent.keyDown(modal, { key: 'Escape' });
    expect(toasts()).not.toHaveAttribute('data-over-sheet');
  });

  it('leaves the toasts in place over a dialog', () => {
    const { modal } = renderScreen('dialog');
    expect(modal).toContainElement(toasts());
    expect(toasts()).not.toHaveAttribute('data-over-sheet');
  });

  it('sets data-backdrop="light" only when backdrop="light"', () => {
    const { rerender } = render(
      <Sheet open onClose={() => {}} title="Obra inventada">
        Corpo
      </Sheet>,
    );
    expect(screen.getByRole('dialog')).not.toHaveAttribute('data-backdrop');

    rerender(
      <Sheet open onClose={() => {}} title="Obra inventada" backdrop="light">
        Corpo
      </Sheet>,
    );
    expect(screen.getByRole('dialog')).toHaveAttribute('data-backdrop', 'light');
  });

  it('prevents vertical wheel and touch scrolling on the light backdrop only, allowing zoom, pinch, horizontal scroll, nested dialogs and toasts', () => {
    // Default sheet: no scroll lock at all (other sheets of the app stay unchanged).
    const { rerender } = render(
      <ToastProvider>
        <Sheet open onClose={() => {}} title="Obra inventada">
          <p>Corpo</p>
        </Sheet>
      </ToastProvider>,
    );
    const defaultWheel = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    document.documentElement.dispatchEvent(defaultWheel);
    expect(defaultWheel.defaultPrevented).toBe(false);

    // Light sheet: blocks vertical wheel and single-touch on the backdrop and non-scrollable area.
    rerender(
      <ToastProvider>
        <Sheet open onClose={() => {}} title="Obra inventada" backdrop="light">
          <div data-testid="sheet-content">Corpo</div>
        </Sheet>
      </ToastProvider>,
    );
    const dialog = screen.getByRole('dialog');

    const wheelEvent = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    dialog.dispatchEvent(wheelEvent);
    expect(wheelEvent.defaultPrevented).toBe(true);

    const docWheel = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    document.documentElement.dispatchEvent(docWheel);
    expect(docWheel.defaultPrevented).toBe(true);

    // Ctrl + wheel (browser zoom) passes through.
    const zoomWheel = new WheelEvent('wheel', {
      deltaY: 120,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.documentElement.dispatchEvent(zoomWheel);
    expect(zoomWheel.defaultPrevented).toBe(false);

    // Horizontal wheel inside the sheet passes through.
    const horizWheel = new WheelEvent('wheel', {
      deltaX: 80,
      deltaY: 10,
      bubbles: true,
      cancelable: true,
    });
    screen.getByTestId('sheet-content').dispatchEvent(horizWheel);
    expect(horizWheel.defaultPrevented).toBe(false);

    // Single-finger vertical touch on backdrop is blocked.
    const touchStart = new Event('touchstart', { bubbles: true, cancelable: true });
    Object.defineProperty(touchStart, 'touches', { value: [{ clientX: 50, clientY: 200 }] });
    dialog.dispatchEvent(touchStart);

    const touchMove = new Event('touchmove', { bubbles: true, cancelable: true });
    Object.defineProperty(touchMove, 'touches', { value: [{ clientX: 50, clientY: 100 }] });
    dialog.dispatchEvent(touchMove);
    expect(touchMove.defaultPrevented).toBe(true);

    // Multi-touch pinch passes through.
    const pinchMove = new Event('touchmove', { bubbles: true, cancelable: true });
    Object.defineProperty(pinchMove, 'touches', {
      value: [
        { clientX: 40, clientY: 100 },
        { clientX: 140, clientY: 200 },
      ],
    });
    dialog.dispatchEvent(pinchMove);
    expect(pinchMove.defaultPrevented).toBe(false);

    // Events inside a toast over the sheet pass through.
    const toastRegion = screen.getByRole('region', { name: 'Notificações' });
    const toastWheel = new WheelEvent('wheel', { deltaY: 60, bubbles: true, cancelable: true });
    toastRegion.dispatchEvent(toastWheel);
    expect(toastWheel.defaultPrevented).toBe(false);

    // Events when another modal Dialog is on top of the sheet pass through.
    rerender(
      <ToastProvider>
        <Sheet open onClose={() => {}} title="Obra inventada" backdrop="light">
          <Dialog open onClose={() => {}} title="Confirmar">
            <p>Topo</p>
          </Dialog>
        </Sheet>
      </ToastProvider>,
    );
    const overDialogWheel = new WheelEvent('wheel', {
      deltaY: 120,
      bubbles: true,
      cancelable: true,
    });
    document.documentElement.dispatchEvent(overDialogWheel);
    expect(overDialogWheel.defaultPrevented).toBe(false);
  });
});

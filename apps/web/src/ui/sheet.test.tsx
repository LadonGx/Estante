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
});

import { StrictMode, useState } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from './dialog';
import { ToastProvider, useToast } from './toast';
import type { ToastContextValue, ToastOptions } from './toast';

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(() => {
  vi.useFakeTimers();
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  // Before the dialog stubs go away: open dialogs close on unmount.
  cleanup();
  vi.useRealTimers();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
  Reflect.deleteProperty(document, 'hidden');
});

function setup(strict = false) {
  const hook = renderHook(() => useToast(), {
    wrapper: ({ children }) => {
      const provider = <ToastProvider>{children}</ToastProvider>;
      return strict ? <StrictMode>{provider}</StrictMode> : provider;
    },
  });
  return {
    ...hook,
    show(options: ToastOptions) {
      act(() => hook.result.current.show(options));
    },
    dismiss(key: string) {
      act(() => hook.result.current.dismiss(key));
    },
  };
}

function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function card(message: string): HTMLElement {
  const element = screen.getByText(message).closest<HTMLElement>('[data-tone]');
  if (element === null) throw new Error(`No toast with "${message}"`);
  return element;
}

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function messages(): string[] {
  const region = screen.getByRole('region', { name: 'Notificações' });
  return [...region.querySelectorAll('[data-tone] p:first-child')].map(
    (node) => node.textContent ?? '',
  );
}

describe('Toast', () => {
  it('shows the message in a status, runs the action and closes without onClose', () => {
    const toast = setup();
    const onClick = vi.fn();
    const onClose = vi.fn();
    toast.show({ message: 'Obra adicionada', action: { label: 'Desfazer', onClick }, onClose });

    expect(screen.getByRole('status')).toHaveTextContent('Obra adicionada');
    expect(screen.getByRole('status')).toContainElement(
      screen.getByRole('button', { name: 'Desfazer' }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('Obra adicionada')).not.toBeInTheDocument();
  });

  it('shows the description under the message', () => {
    const toast = setup();
    toast.show({ message: 'Falhou', description: 'Libere espaço.', tone: 'error' });

    expect(screen.getByRole('alert')).toHaveTextContent('FalhouLibere espaço.');
  });

  it('throws a clear Error when useToast is called outside ToastProvider', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => renderHook(() => useToast())).toThrow(
      'useToast must be used within a ToastProvider',
    );

    consoleErrorSpy.mockRestore();
  });

  it('keeps show and dismiss identical across renders', () => {
    const toast = setup();
    const first: ToastContextValue = toast.result.current;

    toast.show({ message: 'Um' });
    toast.rerender();

    expect(toast.result.current.show).toBe(first.show);
    expect(toast.result.current.dismiss).toBe(first.dismiss);
  });
});

describe('Toast durations', () => {
  const action = { label: 'Desfazer', onClick: () => {} };

  it.each<[string, ToastOptions, number]>([
    ['default tone (info)', { message: 'x' }, 5000],
    ['success', { message: 'x', tone: 'success' }, 5000],
    ['success with an action', { message: 'x', tone: 'success', action }, 8000],
    ['info with an action', { message: 'x', tone: 'info', action }, 5000],
    ['durationMs override', { message: 'x', durationMs: 1200 }, 1200],
    ['error with durationMs', { message: 'x', tone: 'error', durationMs: 900 }, 900],
  ])('closes %s on time, calling onClose once', (_case, options, duration) => {
    const toast = setup();
    const onClose = vi.fn();
    toast.show({ ...options, onClose });

    wait(duration - 1);
    expect(screen.getByText('x')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    wait(1);
    expect(screen.queryByText('x')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each<[string, ToastOptions]>([
    ['error', { message: 'x', tone: 'error' }],
    ['progress', { message: 'x', tone: 'progress' }],
    ['durationMs 0', { message: 'x', durationMs: 0 }],
  ])('gives %s no timer', (_case, options) => {
    const toast = setup();
    toast.show(options);

    wait(60 * 60 * 1000);

    expect(card('x')).toBeInTheDocument();
  });

  it('runs the timers under StrictMode', () => {
    const toast = setup(true);
    const onClose = vi.fn();
    toast.show({ message: 'x', onClose });

    wait(5000);

    expect(screen.queryByText('x')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Toast onClose', () => {
  it('runs once on the close button', () => {
    const toast = setup(true);
    const onClose = vi.fn();
    toast.show({ message: 'x', onClose });

    fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }));
    wait(10_000);

    expect(screen.queryByText('x')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('runs once on dismiss(key); an unknown key does nothing', () => {
    const toast = setup(true);
    const onClose = vi.fn();
    toast.show({ message: 'x', key: 'k', onClose });

    toast.dismiss('other');
    expect(onClose).not.toHaveBeenCalled();

    toast.dismiss('k');
    toast.dismiss('k');
    wait(10_000);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('runs once when the limit removes the toast', () => {
    const toast = setup(true);
    const onClose = vi.fn();
    toast.show({ message: '1', onClose });
    toast.show({ message: '2' });
    toast.show({ message: '3' });
    toast.show({ message: '4' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Toast limit', () => {
  it('keeps at most 3 timed toasts, removing the oldest', () => {
    const toast = setup();
    for (const message of ['1', '2', '3', '4']) toast.show({ message });

    expect(messages()).toEqual(['2', '3', '4']);
  });

  it('never counts nor removes errors, progress and toasts without a timer', () => {
    const toast = setup();
    toast.show({ message: 'erro', tone: 'error' });
    toast.show({ message: 'importando', tone: 'progress' });
    toast.show({ message: 'nova versão', durationMs: 0 });
    for (const message of ['1', '2', '3', '4']) toast.show({ message });

    expect(messages()).toEqual(['erro', 'importando', 'nova versão', '2', '3', '4']);
  });

  it('counts paused toasts too', () => {
    const toast = setup();
    toast.show({ message: '1' });
    fireEvent.mouseEnter(card('1'));
    for (const message of ['2', '3', '4']) toast.show({ message });

    expect(messages()).toEqual(['2', '3', '4']);
  });

  it('shows a success with a working undo while 3 errors are on screen', () => {
    const toast = setup();
    const onClick = vi.fn();
    for (const message of ['e1', 'e2', 'e3']) toast.show({ message, tone: 'error', key: message });
    toast.show({ message: 'feito', tone: 'success', action: { label: 'Desfazer', onClick } });

    expect(messages()).toEqual(['e1', 'e2', 'e3', 'feito']);
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('Toast key', () => {
  it('updates in place: same position and node, new content, timer restarted', () => {
    const toast = setup();
    toast.show({ message: 'antes', key: 'k' });
    toast.show({ message: 'outro', durationMs: 0 });
    const node = card('antes');
    wait(4000);

    toast.show({ message: 'depois', key: 'k' });

    expect(messages()).toEqual(['depois', 'outro']);
    expect(card('depois')).toBe(node);
    wait(4999);
    expect(screen.getByText('depois')).toBeInTheDocument();
    wait(1);
    expect(screen.queryByText('depois')).not.toBeInTheDocument();
  });

  it('removes the timer when the new content has none', () => {
    const toast = setup();
    toast.show({ message: 'com tempo', key: 'k' });
    toast.show({ message: 'sem tempo', key: 'k', tone: 'error' });

    wait(60_000);

    expect(screen.getByRole('alert')).toHaveTextContent('sem tempo');
  });

  it('replaces onClose without calling the old one', () => {
    const toast = setup();
    const first = vi.fn();
    const second = vi.fn();
    toast.show({ message: 'x', key: 'k', onClose: first });
    toast.show({ message: 'y', key: 'k', onClose: second });
    toast.dismiss('k');

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('does not remove the toast just updated when it starts to count for the limit', () => {
    const toast = setup();
    toast.show({ message: 'importando', tone: 'progress', key: 'import' });
    for (const message of ['1', '2', '3']) toast.show({ message });

    toast.show({ message: 'importado', tone: 'success', key: 'import' });

    expect(messages()).toEqual(['importado', '2', '3']);
  });

  it('keeps a toast the action shows again with the same key', () => {
    const toast = setup();
    const onClose = vi.fn();
    toast.show({
      message: 'falhou',
      tone: 'error',
      key: 'k',
      onClose,
      action: {
        label: 'Tentar de novo',
        onClick: () =>
          toast.result.current.show({ message: 'falhou outra vez', tone: 'error', key: 'k' }),
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(messages()).toEqual(['falhou outra vez']);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Toast pause', () => {
  it('pauses on hover and resumes with the remaining time', () => {
    const toast = setup();
    toast.show({ message: 'x', tone: 'success' });
    wait(3000);

    fireEvent.mouseEnter(card('x'));
    wait(60_000);
    expect(screen.getByText('x')).toBeInTheDocument();

    fireEvent.mouseLeave(card('x'));
    wait(1999);
    expect(screen.getByText('x')).toBeInTheDocument();
    wait(1);
    expect(screen.queryByText('x')).not.toBeInTheDocument();
  });

  it('pauses while the focus is inside', () => {
    const toast = setup();
    toast.show({ message: 'x' });
    const close = screen.getByRole('button', { name: 'Fechar aviso' });

    act(() => close.focus());
    wait(60_000);
    expect(screen.getByText('x')).toBeInTheDocument();

    act(() => close.blur());
    wait(5000);
    expect(screen.queryByText('x')).not.toBeInTheDocument();
  });

  it('pauses while the tab is hidden, also for toasts shown then', () => {
    const toast = setup();
    toast.show({ message: 'antes' });
    wait(1000);
    setDocumentHidden(true);
    toast.show({ message: 'durante' });

    wait(60_000);
    expect(messages()).toEqual(['antes', 'durante']);

    setDocumentHidden(false);
    wait(4000);
    expect(messages()).toEqual(['durante']);
    wait(1000);
    expect(messages()).toEqual([]);
  });

  it('resumes only when every reason to pause is over', () => {
    const toast = setup();
    toast.show({ message: 'x' });
    const close = screen.getByRole('button', { name: 'Fechar aviso' });

    fireEvent.mouseEnter(card('x'));
    act(() => close.focus());
    setDocumentHidden(true);
    fireEvent.mouseLeave(card('x'));
    wait(60_000);
    setDocumentHidden(false);
    wait(60_000);
    expect(screen.getByText('x')).toBeInTheDocument();

    act(() => close.blur());
    wait(5000);
    expect(screen.queryByText('x')).not.toBeInTheDocument();
  });

  it('does not stay paused when an update removes the focused action', () => {
    const toast = setup();
    toast.show({
      message: 'x',
      key: 'k',
      durationMs: 0,
      action: { label: 'Ver fila', onClick: () => {} },
    });
    act(() => screen.getByRole('button', { name: 'Ver fila' }).focus());

    toast.show({ message: 'fim', key: 'k', tone: 'success' });
    wait(5000);

    expect(screen.queryByText('fim')).not.toBeInTheDocument();
  });
});

describe('Toast announcements and focus', () => {
  function liveElements(): Element[] {
    return [...document.querySelectorAll('[aria-live], [role="alert"], [role="status"]')];
  }

  it('uses alert for errors and status for the rest, with no nested live regions', () => {
    const toast = setup();
    toast.show({ message: 'erro', tone: 'error' });
    toast.show({ message: 'certo', tone: 'success' });
    toast.show({ message: 'dica' });

    expect(screen.getByRole('alert')).toHaveTextContent('erro');
    expect(screen.getAllByRole('status').map((node) => node.textContent)).toEqual([
      'certo',
      'dica',
    ]);
    for (const element of liveElements()) {
      expect(element.parentElement?.closest('[aria-live], [role="alert"], [role="status"]')).toBe(
        null,
      );
    }
  });

  it('mounts the live region before its text', () => {
    const toast = setup();
    const [slot] = liveElements();
    expect(slot).toBeEmptyDOMElement();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    toast.show({ message: 'x' });

    expect(screen.getByRole('status')).toBe(slot);
    expect(liveElements()).toHaveLength(2);
  });

  it('announces a progress toast at the start and at the end, not on every change', () => {
    const toast = setup();
    const running = (current: number, progress: number): ToastOptions => ({
      key: 'import',
      tone: 'progress',
      message: `Importando ${current} de 5 arquivos`,
      description: 'Você pode continuar usando o app.',
      progress,
    });
    toast.show(running(1, 0));
    const status = screen.getByRole('status');
    const announced = 'Importando 1 de 5 arquivos. Você pode continuar usando o app.';
    expect(status).toHaveTextContent(announced);

    toast.show(running(3, 0.6));

    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe(announced);
    expect(screen.getByText('Importando 3 de 5 arquivos')).toBeInTheDocument();
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '60');
    expect(status.contains(bar)).toBe(false);

    toast.show({ key: 'import', tone: 'success', message: '5 arquivos importados' });

    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('5 arquivos importados');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('never moves the focus, also when the focused toast goes away', () => {
    const outside = document.body.appendChild(document.createElement('button'));
    const toast = setup();
    outside.focus();

    toast.show({ message: 'x', tone: 'error' });
    toast.show({ message: 'y' });
    expect(outside).toHaveFocus();

    const [close] = screen.getAllByRole('button', { name: 'Fechar aviso' });
    act(() => close?.focus());
    fireEvent.click(close as HTMLElement);

    expect(document.body).toHaveFocus();
    outside.remove();
  });
});

describe('Toast with a modal dialog', () => {
  function Harness({ onDialogClose }: { onDialogClose: () => void }) {
    const toast = useToast();
    const [open, setOpen] = useState(false);
    const [nested, setNested] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Abrir
        </button>
        <Dialog
          open={open}
          onClose={() => {
            onDialogClose();
            setOpen(false);
          }}
          title="Editar"
        >
          <button
            type="button"
            onClick={() =>
              toast.show({
                message: 'Não deu',
                tone: 'error',
                action: { label: 'Tentar de novo', onClick: () => {} },
              })
            }
          >
            Salvar
          </button>
          <button type="button" onClick={() => setNested(true)}>
            Confirmar
          </button>
        </Dialog>
        <Dialog open={nested} onClose={() => setNested(false)} title="Certeza?">
          <p>Sim</p>
        </Dialog>
        <button type="button" onClick={() => toast.show({ message: 'fora' })}>
          Avisar
        </button>
      </>
    );
  }

  function renderHarness() {
    const onDialogClose = vi.fn();
    render(
      <ToastProvider>
        <Harness onDialogClose={onDialogClose} />
      </ToastProvider>,
    );
    return { onDialogClose };
  }

  const click = (name: string): void => {
    fireEvent.click(screen.getByRole('button', { name }));
  };

  it('keeps a failure inside the dialog visible and clickable, without closing the dialog', () => {
    const { onDialogClose } = renderHarness();
    click('Abrir');
    click('Salvar');

    const dialog = screen.getByRole('dialog', { name: 'Editar' });
    expect(dialog).toContainElement(screen.getByRole('alert'));

    fireEvent.click(card('Não deu'));
    click('Tentar de novo');
    click('Salvar');
    click('Fechar aviso');

    expect(onDialogClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Editar' })).toBeInTheDocument();
  });

  it('moves the same toasts in and out, keeping their timers and onClose', () => {
    renderHarness();
    click('Avisar');
    const node = card('fora');
    wait(2000);

    click('Abrir');
    expect(screen.getByRole('dialog', { name: 'Editar' })).toContainElement(node);
    expect(card('fora')).toBe(node);
    wait(2000);

    click('Fechar');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(card('fora')).toBe(node);
    expect(node).toBeInTheDocument();
    wait(999);
    expect(node).toBeInTheDocument();
    wait(1);
    expect(node).not.toBeInTheDocument();
  });

  it('follows the topmost dialog', () => {
    renderHarness();
    click('Avisar');
    click('Abrir');
    click('Confirmar');

    expect(screen.getByRole('dialog', { name: 'Certeza?' })).toContainElement(card('fora'));

    const [, closeNested] = screen.getAllByRole('button', { name: 'Fechar' });
    fireEvent.click(closeNested as HTMLElement);

    expect(screen.getByRole('dialog', { name: 'Editar' })).toContainElement(card('fora'));
  });

  it('does not stay paused when the hovered toast moves', () => {
    renderHarness();
    click('Avisar');
    fireEvent.mouseEnter(card('fora'));

    click('Abrir');
    wait(5000);

    expect(screen.queryByText('fora')).not.toBeInTheDocument();
  });

  it('closes the dialog once on cancel (Escape) while a toast has the focus', () => {
    const { onDialogClose } = renderHarness();
    click('Abrir');
    click('Salvar');
    const action = screen.getByRole('button', { name: 'Tentar de novo' });
    act(() => action.focus());

    fireEvent.keyDown(action, { key: 'Escape' });
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));

    expect(onDialogClose).toHaveBeenCalledTimes(1);
  });
});

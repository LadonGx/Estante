import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast } from './toast';

function ToastTrigger({ onAction, durationMs }: { onAction?: () => void; durationMs?: number }) {
  const { show } = useToast();
  return (
    <button
      type="button"
      onClick={() =>
        show({
          message: 'Obra adicionada à biblioteca',
          action: onAction ? { label: 'Desfazer', onClick: onAction } : undefined,
          durationMs,
        })
      }
    >
      Mostrar aviso
    </button>
  );
}

function InvalidConsumer() {
  useToast();
  return null;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Toast', () => {
  it('renders the message inside a polite live region and runs + closes on action click', () => {
    const onAction = vi.fn();
    render(
      <ToastProvider>
        <ToastTrigger onAction={onAction} />
      </ToastProvider>,
    );

    const liveRegion = screen.getByRole('region', { name: 'Notificações' });
    expect(liveRegion).toHaveAttribute('aria-live', 'polite');

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar aviso' }));
    expect(liveRegion).toHaveTextContent('Obra adicionada à biblioteca');

    const actionButton = screen.getByRole('button', { name: 'Desfazer' });
    fireEvent.click(actionButton);

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Obra adicionada à biblioteca')).not.toBeInTheDocument();
  });

  it('auto-dismisses after the default 5000 ms duration', () => {
    vi.useFakeTimers();

    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar aviso' }));
    expect(screen.getByText('Obra adicionada à biblioteca')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(screen.getByText('Obra adicionada à biblioteca')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Obra adicionada à biblioteca')).not.toBeInTheDocument();
  });

  it('throws a clear Error when useToast is called outside ToastProvider', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => render(<InvalidConsumer />)).toThrow(
      'useToast must be used within a ToastProvider',
    );

    consoleErrorSpy.mockRestore();
  });
});

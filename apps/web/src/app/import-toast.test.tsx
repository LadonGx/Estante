import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FEEDBACK_LABELS, IMPORT_TOAST_LABELS } from '../constants/labels';
import type { ImportQueue, ImportQueueItem } from '../features/import/import-queue';
import { ToastProvider } from '../ui';
import { ImportToast } from './import-toast';
import { ROUTES } from './routes';

function createFakeQueue(initial: readonly ImportQueueItem[] = []) {
  let snapshot: readonly ImportQueueItem[] = initial;
  const listeners = new Set<() => void>();

  const queue: ImportQueue = {
    add() {
      // Controlled directly via `setItems` in tests.
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return snapshot;
    },
  };

  function setItems(next: readonly ImportQueueItem[]): void {
    snapshot = next;
    for (const listener of [...listeners]) {
      listener();
    }
  }

  return { queue, setItems };
}

function mountImportToast(initialPath = '/', initialItems: readonly ImportQueueItem[] = []) {
  const { queue, setItems } = createFakeQueue(initialItems);
  const router = createMemoryRouter(
    [
      {
        element: (
          <div>
            <Outlet />
          </div>
        ),
        children: [
          { path: ROUTES.library, element: <div>Biblioteca</div> },
          { path: ROUTES.import, element: <div>Importar</div> },
        ],
      },
      {
        path: ROUTES.reader,
        element: <div>Leitor</div>,
      },
    ],
    { initialEntries: [initialPath] },
  );

  const view = render(
    <ToastProvider>
      <RouterProvider router={router} />
      <ImportToast router={router} queue={queue} />
    </ToastProvider>,
  );

  return { ...view, router, queue, setItems };
}

function getToastCard(): HTMLElement | null {
  return document.querySelector('[data-tone]');
}

describe('ImportToast', () => {
  it('shows progress toast off the Importar screen, survives moving to Reader, and navigates via "Ver fila"', async () => {
    const { router, setItems } = mountImportToast('/');

    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'done' },
        { id: '2', fileName: 'b.cbz', state: 'reading', percent: 50 },
        { id: '3', fileName: 'c.cbz', state: 'queued' },
      ]);
    });

    expect(screen.getByText(IMPORT_TOAST_LABELS.running(2, 3))).toBeInTheDocument();
    expect(screen.getByText(IMPORT_TOAST_LABELS.runningHint)).toBeInTheDocument();
    expect(getToastCard()).toHaveAttribute('data-tone', 'progress');
    expect(screen.getByRole('progressbar')).toBeInTheDocument();

    // Moving to Reader keeps the toast mounted and visible.
    await act(async () => {
      await router.navigate('/ler/file-1');
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.running(2, 3))).toBeInTheDocument();

    // Clicking "Ver fila" navigates to /importar and removes the toast.
    fireEvent.click(screen.getByRole('button', { name: IMPORT_TOAST_LABELS.viewQueue }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(router.state.location.pathname).toBe(ROUTES.import);
    expect(screen.queryByText(IMPORT_TOAST_LABELS.running(2, 3))).not.toBeInTheDocument();

    // Leaving /importar while still running shows the toast again (entering /importar was not closed by hand).
    await act(async () => {
      await router.navigate('/');
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.running(2, 3))).toBeInTheDocument();
  });

  it('stays hidden on /importar and does not show the final summary on or after leaving /importar', async () => {
    const { router, setItems } = mountImportToast(ROUTES.import);

    act(() => {
      setItems([{ id: '1', fileName: 'a.cbz', state: 'reading', percent: 20 }]);
    });
    expect(screen.queryByText(IMPORT_TOAST_LABELS.running(1, 1))).not.toBeInTheDocument();

    // Finishes while the user is on /importar: no summary toast.
    act(() => {
      setItems([{ id: '1', fileName: 'a.cbz', state: 'done' }]);
    });
    expect(screen.queryByText(IMPORT_TOAST_LABELS.done(1))).not.toBeInTheDocument();

    // Leaving /importar does not surface the already-seen result.
    await act(async () => {
      await router.navigate('/');
    });
    expect(screen.queryByText(IMPORT_TOAST_LABELS.done(1))).not.toBeInTheDocument();
  });

  it('stays away when closed by hand until the final summary or a new error', () => {
    const { setItems } = mountImportToast('/');

    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'reading', percent: 30 },
        { id: '2', fileName: 'b.cbz', state: 'queued' },
        { id: '3', fileName: 'c.cbz', state: 'queued' },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.running(1, 3))).toBeInTheDocument();

    // Close by hand.
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.closeToast }));
    expect(screen.queryByText(IMPORT_TOAST_LABELS.running(1, 3))).not.toBeInTheDocument();

    // Progress on the existing files does not bring it back.
    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'done' },
        { id: '2', fileName: 'b.cbz', state: 'reading', percent: 60 },
        { id: '3', fileName: 'c.cbz', state: 'queued' },
      ]);
    });
    expect(screen.queryByText(IMPORT_TOAST_LABELS.running(2, 3))).not.toBeInTheDocument();

    // Final summary DOES come back.
    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'done' },
        { id: '2', fileName: 'b.cbz', state: 'done' },
        { id: '3', fileName: 'c.cbz', state: 'done' },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.done(3))).toBeInTheDocument();
    expect(getToastCard()).toHaveAttribute('data-tone', 'success');
    expect(
      screen.queryByRole('button', { name: IMPORT_TOAST_LABELS.viewQueue }),
    ).not.toBeInTheDocument();
  });

  it('comes back after manual close when a file errors while the batch is still running', () => {
    const { setItems } = mountImportToast('/');

    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'reading', percent: 20 },
        { id: '2', fileName: 'b.cbz', state: 'queued' },
      ]);
    });
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.closeToast }));
    expect(screen.queryByText(IMPORT_TOAST_LABELS.running(1, 2))).not.toBeInTheDocument();

    // File 1 errors while file 2 is still running -> toast returns.
    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'error', message: 'Arquivo corrompido' },
        { id: '2', fileName: 'b.cbz', state: 'reading', percent: 40 },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.running(2, 2))).toBeInTheDocument();
    expect(screen.getByText(IMPORT_TOAST_LABELS.failed(1))).toBeInTheDocument();

    // Finishes with mixed done + error -> error tone with "Ver fila" and counts.
    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'error', message: 'Arquivo corrompido' },
        { id: '2', fileName: 'b.cbz', state: 'done' },
      ]);
    });
    expect(getToastCard()).toHaveAttribute('data-tone', 'error');
    expect(screen.getByText(IMPORT_TOAST_LABELS.done(1))).toBeInTheDocument();
    expect(screen.getByText(IMPORT_TOAST_LABELS.failed(1))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: IMPORT_TOAST_LABELS.viewQueue })).toBeInTheDocument();
  });

  it('shows truthful summaries for all duplicates, all failed, and quota cancellations', () => {
    const { setItems } = mountImportToast('/');

    // Batch 1: all duplicates.
    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'reading' },
        { id: '2', fileName: 'b.cbz', state: 'queued' },
      ]);
    });
    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'duplicate' },
        { id: '2', fileName: 'b.cbz', state: 'duplicate' },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.duplicates(2))).toBeInTheDocument();
    expect(getToastCard()).toHaveAttribute('data-tone', 'info');
    expect(
      screen.queryByRole('button', { name: IMPORT_TOAST_LABELS.viewQueue }),
    ).not.toBeInTheDocument();

    // Batch 2: all failed (fresh batch after queue became empty).
    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'duplicate' },
        { id: '2', fileName: 'b.cbz', state: 'duplicate' },
        { id: '3', fileName: 'c.cbz', state: 'reading' },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.running(1, 1))).toBeInTheDocument();

    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'duplicate' },
        { id: '2', fileName: 'b.cbz', state: 'duplicate' },
        { id: '3', fileName: 'c.cbz', state: 'error', message: 'Erro' },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.failed(1))).toBeInTheDocument();
    expect(getToastCard()).toHaveAttribute('data-tone', 'error');
    expect(screen.getByRole('button', { name: IMPORT_TOAST_LABELS.viewQueue })).toBeInTheDocument();

    // Batch 3: quota error + cancelled remaining files.
    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'duplicate' },
        { id: '2', fileName: 'b.cbz', state: 'duplicate' },
        { id: '3', fileName: 'c.cbz', state: 'error', message: 'Erro' },
        { id: '4', fileName: 'd.cbz', state: 'reading' },
        { id: '5', fileName: 'e.cbz', state: 'queued' },
        { id: '6', fileName: 'f.cbz', state: 'queued' },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.running(1, 3))).toBeInTheDocument();

    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'duplicate' },
        { id: '2', fileName: 'b.cbz', state: 'duplicate' },
        { id: '3', fileName: 'c.cbz', state: 'error', message: 'Erro' },
        { id: '4', fileName: 'd.cbz', state: 'error', message: 'Espaço insuficiente' },
        { id: '5', fileName: 'e.cbz', state: 'cancelled' },
        { id: '6', fileName: 'f.cbz', state: 'cancelled' },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.failed(1))).toBeInTheDocument();
    expect(screen.getByText(IMPORT_TOAST_LABELS.cancelled(2))).toBeInTheDocument();
    expect(getToastCard()).toHaveAttribute('data-tone', 'error');
    expect(screen.getByRole('button', { name: IMPORT_TOAST_LABELS.viewQueue })).toBeInTheDocument();
  });

  it('starts a new batch with fresh counting after the previous batch finishes', () => {
    const { setItems } = mountImportToast('/');

    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'done' },
        { id: '2', fileName: 'b.cbz', state: 'reading' },
      ]);
    });
    // Close batch 1 by hand, then finish it.
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.closeToast }));
    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'done' },
        { id: '2', fileName: 'b.cbz', state: 'done' },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.done(2))).toBeInTheDocument();

    // Add 2 new files -> fresh batch counting 1 of 2 and visible again.
    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'done' },
        { id: '2', fileName: 'b.cbz', state: 'done' },
        { id: '3', fileName: 'c.cbz', state: 'reading' },
        { id: '4', fileName: 'd.cbz', state: 'queued' },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.running(1, 2))).toBeInTheDocument();
    expect(getToastCard()).toHaveAttribute('data-tone', 'progress');

    act(() => {
      setItems([
        { id: '1', fileName: 'a.cbz', state: 'done' },
        { id: '2', fileName: 'b.cbz', state: 'done' },
        { id: '3', fileName: 'c.cbz', state: 'done' },
        { id: '4', fileName: 'd.cbz', state: 'done' },
      ]);
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.done(2))).toBeInTheDocument();
  });
});

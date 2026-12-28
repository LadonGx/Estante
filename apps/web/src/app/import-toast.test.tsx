import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FEEDBACK_LABELS, IMPORT_TOAST_LABELS } from '../constants/labels';
import type {
  ImportQueue,
  ImportQueueItem,
  ImportQueueStatus,
} from '../features/import/import-queue';
import { ToastProvider } from '../ui';
import { ImportToast } from './import-toast';
import { ROUTES } from './routes';

type FakeItem = Omit<ImportQueueItem, 'displayName'>;

const named = (items: readonly FakeItem[]): ImportQueueItem[] =>
  items.map((item) => ({ ...item, displayName: item.fileName }));

function createFakeQueue(initial: readonly FakeItem[] = []) {
  let snapshot: readonly ImportQueueItem[] = named(initial);
  let status: ImportQueueStatus = { state: 'idle', missingBytes: null };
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
    getStatus() {
      return status;
    },
    resume() {
      // The queue's own tests cover it.
    },
    remove() {
      // Controlled directly via `setItems` in tests.
    },
  };

  /** A list holding a paused item is a paused queue. */
  function setItems(next: readonly FakeItem[]): void {
    snapshot = named(next);
    const state = next.some((item) => item.state === 'paused') ? 'paused' : 'idle';
    if (state !== status.state) status = { state, missingBytes: null };
    for (const listener of [...listeners]) {
      listener();
    }
  }

  return { queue, setItems };
}

function mountImportToast(initialPath = '/', initialItems: readonly FakeItem[] = []) {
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

  it('shows truthful summaries for all duplicates, and all failed', () => {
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

  it('shows the paused queue as an error with "Ver fila", and not again once closed', async () => {
    const { router, setItems } = mountImportToast('/');
    const paused: FakeItem[] = [
      { id: '1', fileName: 'a.cbz', state: 'done' },
      { id: '2', fileName: 'b.cbz', state: 'paused' },
      { id: '3', fileName: 'c.cbz', state: 'queued' },
    ];

    act(() => setItems(paused));
    expect(screen.getByText(IMPORT_TOAST_LABELS.noSpace)).toBeInTheDocument();
    expect(getToastCard()).toHaveAttribute('data-tone', 'error');

    // Visiting Importar hides it; leaving without having closed it brings it back.
    fireEvent.click(screen.getByRole('button', { name: IMPORT_TOAST_LABELS.viewQueue }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(router.state.location.pathname).toBe(ROUTES.import);
    expect(screen.queryByText(IMPORT_TOAST_LABELS.noSpace)).not.toBeInTheDocument();
    await act(async () => {
      await router.navigate('/');
    });
    expect(screen.getByText(IMPORT_TOAST_LABELS.noSpace)).toBeInTheDocument();

    // Closed by hand: more files in the same pause do not bring it back.
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.closeToast }));
    act(() => setItems([...paused, { id: '4', fileName: 'd.cbz', state: 'queued' }]));
    expect(screen.queryByText(IMPORT_TOAST_LABELS.noSpace)).not.toBeInTheDocument();

    // Resumed, and full again: a new pause says so.
    act(() => setItems([paused[0]!, { id: '2', fileName: 'b.cbz', state: 'reading' }]));
    act(() => setItems(paused));
    expect(screen.getByText(IMPORT_TOAST_LABELS.noSpace)).toBeInTheDocument();
  });

  it('gives way to progress when the queue continues, and to the summary at the end', () => {
    const { setItems } = mountImportToast('/');

    act(() => setItems([{ id: '1', fileName: 'a.cbz', state: 'paused' }]));
    act(() => setItems([{ id: '1', fileName: 'a.cbz', state: 'reading' }]));
    expect(screen.queryByText(IMPORT_TOAST_LABELS.noSpace)).not.toBeInTheDocument();
    expect(screen.getByText(IMPORT_TOAST_LABELS.running(1, 1))).toBeInTheDocument();

    act(() => setItems([{ id: '1', fileName: 'a.cbz', state: 'done', outcome: 'restored' }]));
    expect(screen.getByText(IMPORT_TOAST_LABELS.done(1))).toBeInTheDocument();
    expect(getToastCard()).toHaveAttribute('data-tone', 'success');
  });

  it('neither repeats nor loses a summary when items are removed', () => {
    const { setItems } = mountImportToast('/');
    const done: FakeItem = { id: '1', fileName: 'a.cbz', state: 'done' };
    const failed: FakeItem = { id: '2', fileName: 'b.cbz', state: 'error' };

    act(() =>
      setItems([
        { ...done, state: 'reading' },
        { ...failed, state: 'queued' },
      ]),
    );
    act(() => setItems([done, failed]));
    expect(screen.getByText(IMPORT_TOAST_LABELS.failed(1))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.closeToast }));

    // Removing what was summed up says nothing again.
    act(() => setItems([done]));
    expect(getToastCard()).toBeNull();

    // The next batch is counted on its own, although the list is shorter than before.
    act(() => setItems([done, { id: '3', fileName: 'c.cbz', state: 'reading' }]));
    expect(screen.getByText(IMPORT_TOAST_LABELS.running(1, 1))).toBeInTheDocument();
    act(() => setItems([done, { id: '3', fileName: 'c.cbz', state: 'done' }]));
    expect(screen.getByText(IMPORT_TOAST_LABELS.done(1))).toBeInTheDocument();
  });

  it('sums up what ended when the rest of the batch is removed, and drops an empty progress', () => {
    const { setItems } = mountImportToast('/');
    const paused: FakeItem = { id: '2', fileName: 'b.cbz', state: 'paused' };

    act(() => setItems([{ id: '1', fileName: 'a.cbz', state: 'done' }, paused]));
    act(() => setItems([{ id: '1', fileName: 'a.cbz', state: 'done' }]));
    expect(screen.queryByText(IMPORT_TOAST_LABELS.noSpace)).not.toBeInTheDocument();
    expect(screen.getByText(IMPORT_TOAST_LABELS.done(1))).toBeInTheDocument();

    act(() => setItems([{ id: '3', fileName: 'c.cbz', state: 'queued' }]));
    expect(screen.getByText(IMPORT_TOAST_LABELS.running(1, 1))).toBeInTheDocument();
    act(() => setItems([]));
    expect(getToastCard()).toBeNull();
  });
});

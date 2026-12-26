import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PWA_LABELS } from '../constants/labels';
import { ToastProvider, useToast } from '../ui';
import { PwaUpdatePrompt } from './pwa-update-prompt';

const sw = vi.hoisted(() => ({
  needRefresh: false,
  updateServiceWorker: vi.fn<(reloadPage?: boolean) => Promise<void>>(),
}));

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [sw.needRefresh, vi.fn()],
    offlineReady: [true, vi.fn()],
    updateServiceWorker: sw.updateServiceWorker,
  }),
}));

// A new element each time: re-rendering with the same element would let React skip the subtree.
function promptTree() {
  return (
    <StrictMode>
      <ToastProvider>
        <PwaUpdatePrompt />
      </ToastProvider>
    </StrictMode>
  );
}

function renderPrompt() {
  const view = render(promptTree());
  return { ...view, rerenderPrompt: () => view.rerender(promptTree()) };
}

describe('PwaUpdatePrompt', () => {
  const reload = vi.fn();
  const originalLocation = window.location;

  beforeEach(() => {
    vi.useFakeTimers();
    sw.needRefresh = false;
    sw.updateServiceWorker.mockReset();
    sw.updateServiceWorker.mockResolvedValue(undefined);
    reload.mockReset();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, reload },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  });

  it('shows nothing when there is no new version (offline ready is ignored)', () => {
    renderPrompt();

    expect(screen.queryByText(PWA_LABELS.updateAvailable)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: PWA_LABELS.update })).not.toBeInTheDocument();
  });

  it('shows exactly one toast per detected version, even in StrictMode and after re-renders', () => {
    sw.needRefresh = true;
    const { rerenderPrompt } = renderPrompt();

    expect(screen.getAllByText(PWA_LABELS.updateAvailable)).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: PWA_LABELS.update })).toHaveLength(1);

    rerenderPrompt();
    rerenderPrompt();

    expect(screen.getAllByText(PWA_LABELS.updateAvailable)).toHaveLength(1);
  });

  it('keeps the toast until the user acts on it', () => {
    sw.needRefresh = true;
    renderPrompt();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(screen.getByText(PWA_LABELS.updateAvailable)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: PWA_LABELS.update })).toBeInTheDocument();
  });

  it('updates the service worker on "Atualizar" and never reloads by itself', () => {
    sw.needRefresh = true;
    renderPrompt();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(sw.updateServiceWorker).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: PWA_LABELS.update }));

    expect(sw.updateServiceWorker).toHaveBeenCalledTimes(1);
    expect(sw.updateServiceWorker).toHaveBeenCalledWith(true);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.queryByText(PWA_LABELS.updateAvailable)).not.toBeInTheDocument();
  });

  it('announces a version detected after mount, and a later version again once acted upon', () => {
    const { rerenderPrompt } = renderPrompt();
    expect(screen.queryByText(PWA_LABELS.updateAvailable)).not.toBeInTheDocument();

    sw.needRefresh = true;
    rerenderPrompt();
    rerenderPrompt();
    expect(screen.getAllByText(PWA_LABELS.updateAvailable)).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: PWA_LABELS.update }));
    expect(screen.queryByText(PWA_LABELS.updateAvailable)).not.toBeInTheDocument();

    sw.needRefresh = false;
    rerenderPrompt();
    sw.needRefresh = true;
    rerenderPrompt();
    rerenderPrompt();

    expect(screen.getAllByText(PWA_LABELS.updateAvailable)).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it('uses tone "info" and key "app-update" and is never evicted by timed toasts', () => {
    sw.needRefresh = true;
    let controls: ReturnType<typeof useToast> | null = null;
    function Probe(): null {
      controls = useToast();
      return null;
    }

    render(
      <ToastProvider>
        <PwaUpdatePrompt />
        <Probe />
      </ToastProvider>,
    );

    const toastCard = document.querySelector('[data-tone="info"]');
    expect(toastCard).not.toBeNull();
    expect(toastCard).toHaveTextContent(PWA_LABELS.updateAvailable);

    // 4 timed toasts do not evict the persistent update toast.
    act(() => {
      for (let i = 1; i <= 4; i += 1) {
        controls!.show({ tone: 'success', message: `Aviso ${i}` });
      }
    });
    expect(screen.getByText(PWA_LABELS.updateAvailable)).toBeInTheDocument();

    // Dismissing by key 'app-update' removes it.
    act(() => {
      controls!.dismiss('app-update');
    });
    expect(screen.queryByText(PWA_LABELS.updateAvailable)).not.toBeInTheDocument();
  });
});

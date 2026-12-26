import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '@estante/shared';
import { LIBRARY_LABELS, LOADING_LABELS } from '../../constants/labels';
import type { LibrarySnapshot } from '../../data/repos';
import { ToastProvider } from '../../ui';
import { LibraryPage } from './library-page';
import { LibrarySkeleton } from './library-skeleton';
import { writeLibrarySkeletonHint } from './skeleton-hint';

const mockData = vi.hoisted(() => ({
  snapshot: undefined as LibrarySnapshot | undefined,
  settings: undefined as AppSettings | null | undefined,
}));

vi.mock('../../data/repos', async () => {
  const actual = await vi.importActual<typeof import('../../data/repos')>('../../data/repos');
  return {
    ...actual,
    useLibrarySnapshot: () => mockData.snapshot,
    useAppSettings: () => mockData.settings,
  };
});

const EMPTY_SNAPSHOT: LibrarySnapshot = {
  works: [],
  files: [],
  progress: [],
  categories: [],
  links: [],
};

const DEFAULT_SETTINGS: AppSettings = {
  id: 'settings-1',
  ownerId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
  ...DEFAULT_APP_SETTINGS,
  theme: 'matte',
  sidebar: false,
  gridDensity: 'comfortable',
  showContinueReading: true,
  librarySort: 'title',
};

function renderLibrary(initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastProvider>
        <LibraryPage />
      </ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  mockData.snapshot = undefined;
  mockData.settings = undefined;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('LibraryPage delayed skeleton loading', () => {
  it('never shows a skeleton for a 100 ms load, keeping an aria-busy container with static heading', () => {
    const view = renderLibrary();

    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(
      screen.queryByRole('heading', { name: LIBRARY_LABELS.continueReading }),
    ).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(
      screen.queryByRole('heading', { name: LIBRARY_LABELS.continueReading }),
    ).not.toBeInTheDocument();

    mockData.snapshot = EMPTY_SNAPSHOT;
    mockData.settings = DEFAULT_SETTINGS;
    view.rerender(
      <MemoryRouter initialEntries={['/']}>
        <ToastProvider>
          <LibraryPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText(LIBRARY_LABELS.emptyTitle)).toBeInTheDocument();
    expect(view.container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('shows the skeleton after 200 ms on a 1 s load, announces its status, and swaps cleanly when data arrives', () => {
    writeLibrarySkeletonHint({ empty: false, hasContinue: true, density: 'comfortable' });
    const view = renderLibrary();

    act(() => {
      vi.advanceTimersByTime(199);
    });
    expect(
      screen.queryByRole('heading', { name: LIBRARY_LABELS.continueReading }),
    ).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(
      screen.getByRole('heading', { name: LIBRARY_LABELS.continueReading }),
    ).toBeInTheDocument();
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();

    // SkeletonScreen announces its status 100 ms after mounting.
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByRole('status')).toHaveTextContent(LOADING_LABELS.library);

    // Total 1 s load.
    act(() => {
      vi.advanceTimersByTime(700);
    });
    mockData.snapshot = EMPTY_SNAPSHOT;
    mockData.settings = DEFAULT_SETTINGS;
    view.rerender(
      <MemoryRouter initialEntries={['/']}>
        <ToastProvider>
          <LibraryPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText(LIBRARY_LABELS.emptyTitle)).toBeInTheDocument();
    expect(view.container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('waits for both snapshot and settings before leaving loading state', () => {
    writeLibrarySkeletonHint({ empty: false, hasContinue: false, density: 'compact' });
    const view = renderLibrary();

    // Snapshot arrives at 250 ms while settings is still undefined.
    act(() => {
      vi.advanceTimersByTime(250);
    });
    mockData.snapshot = EMPTY_SNAPSHOT;
    view.rerender(
      <MemoryRouter initialEntries={['/']}>
        <ToastProvider>
          <LibraryPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    // Still loading: must not render real content in default density yet.
    expect(screen.queryByText(LIBRARY_LABELS.emptyTitle)).not.toBeInTheDocument();
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();

    // Settings arrives after minimum visible duration.
    act(() => {
      vi.advanceTimersByTime(300);
    });
    mockData.settings = DEFAULT_SETTINGS;
    view.rerender(
      <MemoryRouter initialEntries={['/']}>
        <ToastProvider>
          <LibraryPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText(LIBRARY_LABELS.emptyTitle)).toBeInTheDocument();
  });
});

describe('LibrarySkeleton hint shapes', () => {
  it('renders only the busy container when hint.empty is true', () => {
    writeLibrarySkeletonHint({ empty: true, hasContinue: false, density: 'comfortable' });
    const { container } = render(<LibrarySkeleton />);

    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(
      screen.queryByRole('heading', { name: LIBRARY_LABELS.continueReading }),
    ).not.toBeInTheDocument();
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(0);
  });

  it('omits continue-reading strip when hint.hasContinue is false', () => {
    writeLibrarySkeletonHint({ empty: false, hasContinue: false, density: 'comfortable' });
    const { container } = render(<LibrarySkeleton />);

    expect(
      screen.queryByRole('heading', { name: LIBRARY_LABELS.continueReading }),
    ).not.toBeInTheDocument();
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
  });

  it.each(['comfortable', 'compact', 'list'] as const)(
    'renders placeholder rows for the %s density',
    (density) => {
      writeLibrarySkeletonHint({ empty: false, hasContinue: true, density });
      const { container } = render(<LibrarySkeleton />);

      expect(
        screen.getByRole('heading', { name: LIBRARY_LABELS.continueReading }),
      ).toBeInTheDocument();
      expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
    },
  );
});

import { render, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { ToastProvider } from '../ui';
import { FileDrop } from './file-drop';
import { routes } from './router';
import { DESKTOP_QUERY } from './use-media-query';

/** jsdom has no `matchMedia`: stub it so only the desktop query can match. */
export function mockViewport(desktop: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === DESKTOP_QUERY ? desktop : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

/** Renders the app and returns immediately, before the settings query resolves. */
export function renderAppNow(path: string): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <FileDrop>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </FileDrop>,
  );
  return router;
}

/** Waits until the app shell left its loading state (the desktop shell waits for the settings). */
export async function waitForShell(): Promise<void> {
  await waitFor(() => {
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });
}

/** Renders the app and waits for the shell, like a user would see it. */
export async function renderApp(path: string): Promise<ReturnType<typeof createMemoryRouter>> {
  const router = renderAppNow(path);
  await waitForShell();
  return router;
}

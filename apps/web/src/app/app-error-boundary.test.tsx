import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ERROR_LABELS } from '../constants/labels';
import { AppErrorBoundary, AppErrorFallback } from './app-error-boundary';
import { routes } from './router';

function Boom({ message = 'INTERNAL_TECHNICAL_STACK_DETAILS' }: { message?: string }): never {
  throw new Error(message);
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AppErrorBoundary', () => {
  it('catches uncaught render errors without ToastProvider, hides technical text, and reloads', () => {
    const reload = vi.fn();

    render(
      <AppErrorBoundary onReload={reload}>
        <Boom />
      </AppErrorBoundary>,
    );

    expect(
      screen.getByRole('heading', { level: 1, name: APP_ERROR_LABELS.title }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/INTERNAL_TECHNICAL_STACK_DETAILS/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Error/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: APP_ERROR_LABELS.reload }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('catches route render errors via React Router errorElement without ToastProvider', () => {
    const reload = vi.fn();
    const router = createMemoryRouter(
      [
        {
          path: '/',
          errorElement: <AppErrorFallback onReload={reload} />,
          children: [{ index: true, element: <Boom message="SECRET_ROUTE_CRASH" /> }],
        },
      ],
      { initialEntries: ['/'] },
    );

    render(<RouterProvider router={router} />);

    expect(
      screen.getByRole('heading', { level: 1, name: APP_ERROR_LABELS.title }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/SECRET_ROUTE_CRASH/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Unexpected Application Error/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: APP_ERROR_LABELS.reload }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('wires an errorElement on every top-level route in router.tsx', () => {
    expect(routes.length).toBeGreaterThanOrEqual(2);
    for (const route of routes) {
      expect(route.errorElement).toBeDefined();
    }
  });
});

import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNSUPPORTED_BROWSER_LABELS } from '../constants/labels';
import { App } from './app';
import { mockViewport, waitForShell } from './test-utils';

vi.mock('./pwa-update-prompt', () => ({
  PwaUpdatePrompt: () => <div data-testid="pwa-update-prompt" />,
}));

beforeEach(() => {
  mockViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('renders the router with the library at the root', async () => {
    render(<App checkOpfs={async () => true} />);
    await waitForShell();
    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
    expect(screen.getByTestId('pwa-update-prompt')).toBeInTheDocument();
  });

  it('shows only the pending screen while the check is unresolved', () => {
    const { container } = render(<App checkOpfs={() => new Promise<boolean>(() => {})} />);

    expect(container.children).toHaveLength(1);
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByText(UNSUPPORTED_BROWSER_LABELS.message)).not.toBeInTheDocument();
  });

  it('shows only the unsupported notice when OPFS is unavailable', async () => {
    render(<App checkOpfs={async () => false} />);

    expect(await screen.findByText(UNSUPPORTED_BROWSER_LABELS.message)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Biblioteca' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('pwa-update-prompt')).not.toBeInTheDocument();
  });

  it('treats a rejected check as unsupported', async () => {
    render(<App checkOpfs={() => Promise.reject(new Error('OPFS unavailable'))} />);

    expect(await screen.findByText(UNSUPPORTED_BROWSER_LABELS.message)).toBeInTheDocument();
  });
});

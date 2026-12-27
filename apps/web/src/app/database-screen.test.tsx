import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATABASE_LABELS } from '../constants/labels';
import { DatabaseScreen } from './database-screen';

describe('DatabaseScreen', () => {
  const originalLocation = window.location;

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  });

  it('renders the blocked message inside main with a heading, alert announcement, and no button', () => {
    render(<DatabaseScreen status="blocked" onRetry={vi.fn()} onReload={vi.fn()} />);

    const main = screen.getByRole('main');
    const alert = within(main).getByRole('alert');
    expect(
      within(alert).getByRole('heading', { name: DATABASE_LABELS.blockedTitle }),
    ).toBeInTheDocument();
    expect(within(alert).getByText(DATABASE_LABELS.blockedDescription)).toBeInTheDocument();
    expect(within(main).queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders the outdated message with a focusable Recarregar button that reloads the page', () => {
    const onReload = vi.fn();
    render(<DatabaseScreen status="outdated" onRetry={vi.fn()} onReload={onReload} />);

    const main = screen.getByRole('main');
    const alert = within(main).getByRole('alert');
    expect(
      within(alert).getByRole('heading', { name: DATABASE_LABELS.outdatedTitle }),
    ).toBeInTheDocument();
    expect(within(alert).getByText(DATABASE_LABELS.outdatedDescription)).toBeInTheDocument();

    const button = within(main).getByRole('button', { name: DATABASE_LABELS.outdatedAction });
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('defaults Recarregar to window.location.reload', () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, reload },
    });

    render(<DatabaseScreen status="outdated" onRetry={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: DATABASE_LABELS.outdatedAction }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('renders the failed message with a focusable Tentar de novo button and never suggests deleting', () => {
    const onRetry = vi.fn();
    render(<DatabaseScreen status="failed" onRetry={onRetry} onReload={vi.fn()} />);

    const main = screen.getByRole('main');
    const alert = within(main).getByRole('alert');
    expect(
      within(alert).getByRole('heading', { name: DATABASE_LABELS.failedTitle }),
    ).toBeInTheDocument();
    expect(within(alert).getByText(DATABASE_LABELS.failedDescription)).toBeInTheDocument();
    expect(main.textContent).not.toMatch(/apagar|excluir|recriar|deletar|perdeu|perdidos/i);

    const button = within(main).getByRole('button', { name: DATABASE_LABELS.failedAction });
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

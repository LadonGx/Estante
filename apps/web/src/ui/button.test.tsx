import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FormEvent } from 'react';
import {
  Button,
  EmptyState,
  IconHistory,
  IconLibrary,
  IconSettings,
  IconStar,
  Pill,
} from './index';
import emptyStyles from './empty-state.module.css';

describe('Button, Pill, EmptyState, and icons', () => {
  it('renders Button with default type="button"', () => {
    render(<Button variant="primary">Importar</Button>);
    const button = screen.getByRole('button', { name: 'Importar' });
    expect(button).toHaveAttribute('type', 'button');
  });

  it('ignores clicks and form submits while busy, without becoming disabled', () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((event: FormEvent) => event.preventDefault());
    const onParentClick = vi.fn();
    const view = (busy: boolean) => (
      <form onSubmit={onSubmit} onClick={onParentClick}>
        <Button type="submit" busy={busy} onClick={onClick}>
          Salvar
        </Button>
      </form>
    );
    const { rerender } = render(view(true));
    const button = screen.getByRole('button', { name: 'Salvar' });

    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    expect(button.querySelector('svg')).toBeInTheDocument();

    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);

    expect(button).toHaveFocus();
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onParentClick).not.toHaveBeenCalled();

    rerender(view(false));

    expect(screen.getByRole('button', { name: 'Salvar' })).toBe(button);
    expect(button).not.toHaveAttribute('aria-busy');
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button.querySelector('svg')).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('keeps the children as they are when `busy` is not used', () => {
    render(<Button>Abrir</Button>);
    const button = screen.getByRole('button', { name: 'Abrir' });

    expect(button.childElementCount).toBe(0);
    expect(button).not.toHaveAttribute('aria-busy');
  });

  it('renders Pill as a non-interactive span', () => {
    render(<Pill tone="success">Em andamento</Pill>);
    const pill = screen.getByText('Em andamento');
    expect(pill.tagName).toBe('SPAN');
  });

  it('renders EmptyState with title, description, icon, and action', () => {
    render(
      <EmptyState
        title="Sua estante está vazia"
        description="Importe arquivos para começar a ler."
        icon={<IconLibrary />}
        action={<Button variant="primary">Importar arquivos</Button>}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Sua estante está vazia' })).toBeInTheDocument();
    expect(screen.getByText('Importe arquivos para começar a ler.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Importar arquivos' })).toBeInTheDocument();
  });

  it('drops the border only in the EmptyState page variant', () => {
    const containerClass = emptyStyles.container ?? '';
    const pageClass = emptyStyles.page ?? '';
    expect(containerClass).not.toBe('');
    expect(pageClass).not.toBe('');

    const { container, rerender } = render(<EmptyState title="Padrão" />);
    expect(container.firstElementChild).toHaveClass(containerClass);
    expect(container.firstElementChild).not.toHaveClass(pageClass);

    rerender(<EmptyState title="Página" variant="page" />);
    expect(container.firstElementChild).toHaveClass(containerClass);
    expect(container.firstElementChild).toHaveClass(pageClass);

    const css = readFileSync(resolve(import.meta.dirname, 'empty-state.module.css'), 'utf8');
    expect(css).toMatch(/\.container\s*\{[^}]*border:\s*1px solid var\(--border\)/s);
    expect(css).toMatch(/\.page\s*\{[^}]*border:\s*0;/s);
  });

  it('renders the four navigation icons on a 24x24 grid with consistent stroke weight', () => {
    const { container } = render(
      <>
        <IconLibrary data-testid="icon-library" />
        <IconStar data-testid="icon-star" />
        <IconHistory data-testid="icon-history" />
        <IconSettings data-testid="icon-settings" />
      </>,
    );

    const svgs = Array.from(container.querySelectorAll('svg'));
    expect(svgs).toHaveLength(4);
    for (const svg of svgs) {
      expect(svg).toHaveAttribute('viewBox', '0 0 24 24');
      expect(svg).toHaveAttribute('stroke-width', '1.85');
      expect(svg).toHaveAttribute('fill', 'none');
    }

    // Library: three upright spines (rects) without a shelf or tilted path.
    const library = screen.getByTestId('icon-library');
    expect(library.querySelectorAll('rect')).toHaveLength(3);
    expect(library.querySelectorAll('path')).toHaveLength(0);

    // Novos: five-pointed star path.
    const star = screen.getByTestId('icon-star');
    expect(star.querySelectorAll('path')).toHaveLength(1);

    // Histórico: closed circle clock with hands, no rewind arrow.
    const history = screen.getByTestId('icon-history');
    expect(history.querySelectorAll('circle')).toHaveLength(1);
    expect(history.querySelectorAll('path')).toHaveLength(1);

    // Configurações: continuous gear contour around a center circle.
    const settings = screen.getByTestId('icon-settings');
    expect(settings.querySelectorAll('circle')).toHaveLength(1);
    expect(settings.querySelectorAll('path')).toHaveLength(1);
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FormEvent } from 'react';
import { Button, EmptyState, IconLibrary, Pill } from './index';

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
});

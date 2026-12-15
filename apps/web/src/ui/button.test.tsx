import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button, EmptyState, IconLibrary, Pill } from './index';

describe('Button, Pill, EmptyState, and icons', () => {
  it('renders Button with default type="button"', () => {
    render(<Button variant="primary">Importar</Button>);
    const button = screen.getByRole('button', { name: 'Importar' });
    expect(button).toHaveAttribute('type', 'button');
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

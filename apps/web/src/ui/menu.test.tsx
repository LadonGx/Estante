import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Menu } from './menu';

function renderMenu(onSelect = vi.fn()) {
  const items = [
    { id: 'manga', label: 'Mangás', onSelect: () => onSelect('manga') },
    { id: 'comic', label: 'HQs', onSelect: () => onSelect('comic') },
    { id: 'book', label: 'Livros', onSelect: () => onSelect('book') },
  ];

  render(
    <div>
      <Menu label="Ler" items={items} />
      <button type="button">Fora</button>
    </div>,
  );

  return { onSelect };
}

describe('Menu', () => {
  it('opens with Enter, focuses first item, wraps with arrows, and selects with Enter', () => {
    const { onSelect } = renderMenu();
    const trigger = screen.getByRole('button', { name: 'Ler' });

    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.keyDown(trigger, { key: 'Enter' });

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveFocus();

    // ArrowUp wraps to last
    fireEvent.keyDown(items[0]!, { key: 'ArrowUp' });
    expect(items[2]).toHaveFocus();

    // ArrowDown wraps to first
    fireEvent.keyDown(items[2]!, { key: 'ArrowDown' });
    expect(items[0]).toHaveFocus();

    // End / Home
    fireEvent.keyDown(items[0]!, { key: 'End' });
    expect(items[2]).toHaveFocus();
    fireEvent.keyDown(items[2]!, { key: 'Home' });
    expect(items[0]).toHaveFocus();

    // Move to second and select with Enter
    fireEvent.keyDown(items[0]!, { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(items[1]!, { key: 'Enter' });

    expect(onSelect).toHaveBeenCalledWith('comic');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('opens with ArrowDown focusing first and ArrowUp focusing last', () => {
    renderMenu();
    const trigger = screen.getByRole('button', { name: 'Ler' });

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getAllByRole('menuitem')[0]).toHaveFocus();

    // Escape closes and returns focus to trigger
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0]!, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();

    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    const items = screen.getAllByRole('menuitem');
    expect(items[items.length - 1]).toHaveFocus();
  });

  it('closes on Tab and on outside pointerdown', () => {
    renderMenu();
    const trigger = screen.getByRole('button', { name: 'Ler' });
    const outsideButton = screen.getByRole('button', { name: 'Fora' });

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.keyDown(screen.getAllByRole('menuitem')[0]!, { key: 'Tab' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.pointerDown(outsideButton);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('Menu with an icon trigger', () => {
  function renderIconMenu() {
    render(
      <Menu
        label="Mais opções"
        triggerIcon={
          <span data-testid="trigger-icon" aria-hidden="true">
            ⋮
          </span>
        }
        items={[{ id: 'open', label: 'Abrir', onSelect: vi.fn() }]}
      />,
    );
  }

  it('has the label as accessible name and no chevron', () => {
    renderIconMenu();
    const trigger = screen.getByRole('button', { name: 'Mais opções' });

    expect(trigger).toContainElement(screen.getByTestId('trigger-icon'));
    // The only chevron of a text trigger is an svg; an icon trigger renders none.
    expect(trigger.querySelector('svg')).toBeNull();
    expect(trigger).not.toHaveTextContent('Mais opções');
  });

  it('opens on click', () => {
    renderIconMenu();
    const trigger = screen.getByRole('button', { name: 'Mais opções' });

    fireEvent.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('menuitem')).toHaveLength(1);
  });
});

describe('Menu danger item', () => {
  it('renders a destructive item with the danger style', () => {
    render(
      <Menu
        label="Mais opções"
        items={[
          { id: 'open', label: 'Abrir', onSelect: vi.fn() },
          { id: 'delete', label: 'Excluir', onSelect: vi.fn(), danger: true },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));

    expect(screen.getByRole('menuitem', { name: 'Excluir' }).className).toMatch(/danger/);
    expect(screen.getByRole('menuitem', { name: 'Abrir' }).className).not.toMatch(/danger/);
  });
});

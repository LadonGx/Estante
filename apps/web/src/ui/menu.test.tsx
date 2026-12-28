import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHEET_QUERY } from '../app/use-media-query';
import { Dialog } from './dialog';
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

  it('keeps the focus on a press on its padding, so Escape still closes it', () => {
    renderMenu();
    const trigger = screen.getByRole('button', { name: 'Ler' });
    fireEvent.keyDown(trigger, { key: 'Enter' });

    // `false`: the default of the press, which moves the focus, was prevented.
    expect(fireEvent.mouseDown(screen.getByRole('menu'))).toBe(false);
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

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

/** jsdom has no `matchMedia`; returns a way to change the answer of `SHEET_QUERY`. */
function mockSheetViewport(initial: boolean): (next: boolean) => void {
  let matches = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === SHEET_QUERY && matches;
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
  return (next) => {
    matches = next;
    act(() => {
      for (const listener of listeners) listener();
    });
  };
}

function mockDialogs(): void {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    HTMLDialogElement.prototype.showModal = originalShowModal;
    HTMLDialogElement.prototype.close = originalClose;
  });
}

/** A menu inside a clickable card, with an item that opens a dialog. */
function Card({
  onCardEvent = () => {},
  onSelect = () => {},
  header = true,
}: {
  onCardEvent?: () => void;
  onSelect?: () => void;
  header?: boolean;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  return (
    <div onClick={onCardEvent} onKeyDown={onCardEvent} onPointerDown={onCardEvent}>
      <Menu
        label="Mais opções"
        triggerIcon={<span aria-hidden="true">⋮</span>}
        sheet={header ? { title: 'Obra inventada', subtitle: 'Autora inventada' } : undefined}
        items={[
          {
            id: 'details',
            label: 'Detalhes',
            icon: <span data-testid="item-icon" />,
            onSelect: () => {
              onSelect();
              setDialogOpen(true);
            },
          },
          { id: 'remove', label: 'Remover', danger: true, separatorBefore: true, onSelect },
        ]}
      />
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Detalhes">
        Conteúdo
      </Dialog>
    </div>
  );
}

const trigger = () => screen.getByRole('button', { name: 'Mais opções' });

function openMenu(): void {
  fireEvent.click(trigger());
}

describe('Menu in a portal', () => {
  mockDialogs();

  function stubGeometry(triggerRect: { top: number; left: number }) {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(120);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: triggerRect.left, y: triggerRect.top, width: 36, height: 36 }),
    );
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 800);
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the list in the body, under the trigger', () => {
    stubGeometry({ top: 100, left: 300 });
    render(<Card />);
    openMenu();

    const menu = screen.getByRole('menu');
    expect(menu.parentElement).toBe(document.body);
    expect(menu.style.top).toBe('142px');
    expect(menu.style.left).toBe('300px');
    expect(screen.getByRole('separator')).toBeInTheDocument();
  });

  it('opens upwards near the bottom and stays inside the right edge', () => {
    stubGeometry({ top: 750, left: 950 });
    render(<Card />);
    openMenu();

    const menu = screen.getByRole('menu');
    expect(menu.style.top).toBe('624px');
    expect(menu.style.left).toBe('792px');
  });

  it('renders inside the modal dialog that holds the trigger', () => {
    render(
      <Dialog open onClose={() => {}} title="Editar">
        <Menu label="Mais opções" items={[{ id: 'a', label: 'Item', onSelect: () => {} }]} />
      </Dialog>,
    );
    openMenu();

    expect(screen.getByRole('menu').parentElement).toBe(screen.getByRole('dialog'));
  });

  /** The menu listens to scrolls from its first frame on. */
  const firstFrame = () =>
    act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

  it('ignores a scroll reported before its first frame', () => {
    render(<Card />);
    openMenu();

    fireEvent.scroll(document);

    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it.each([
    ['a scroll of the page', () => fireEvent.scroll(document)],
    ['a resize', () => fireEvent(window, new Event('resize'))],
  ])('closes on %s and keeps the focus on the trigger', async (_case, move) => {
    render(<Card />);
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    await firstFrame();

    act(() => {
      move();
    });

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('stays open on a scroll inside itself and on a press inside', async () => {
    const onCardEvent = vi.fn();
    render(<Card onCardEvent={onCardEvent} />);
    openMenu();
    await firstFrame();
    onCardEvent.mockClear();

    fireEvent.scroll(screen.getByRole('menu'));
    fireEvent.pointerDown(screen.getByRole('menuitem', { name: 'Detalhes' }));

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(onCardEvent).not.toHaveBeenCalled();
  });

  it('keeps the events of the list away from the card around the trigger', () => {
    const onCardEvent = vi.fn();
    const onSelect = vi.fn();
    render(<Card onCardEvent={onCardEvent} onSelect={onSelect} />);
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    onCardEvent.mockClear();

    const item = screen.getByRole('menuitem', { name: 'Remover' });
    fireEvent.keyDown(item, { key: 'ArrowUp' });
    fireEvent.click(item);

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onCardEvent).not.toHaveBeenCalled();
  });

  it('continues from the trigger on Tab, without preventing it', () => {
    render(<Card />);
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });

    const notPrevented = fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Detalhes' }), {
      key: 'Tab',
    });

    expect(notPrevented).toBe(true);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('returns the focus to the trigger after the dialog an item opened closes', () => {
    render(<Card />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Detalhes' }));

    const dialog = screen.getByRole('dialog', { name: 'Detalhes' });
    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(trigger()).toHaveFocus();
  });
});

describe('Menu as a sheet', () => {
  mockDialogs();

  it('opens a sheet with the header and the items instead of the popover', () => {
    mockSheetViewport(true);
    render(<Card />);
    expect(trigger()).toHaveAttribute('aria-haspopup', 'dialog');
    openMenu();

    const sheet = screen.getByRole('dialog', { name: 'Obra inventada' });
    expect(within(sheet).getByText('Autora inventada')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Detalhes' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Remover' }).className).toMatch(/danger/);
    expect(within(sheet).getByTestId('item-icon')).toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps the popover without a sheet header', () => {
    mockSheetViewport(true);
    render(<Card header={false} />);
    openMenu();

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['Esc', () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })],
    ['the backdrop', () => fireEvent.click(screen.getByRole('dialog'))],
  ])('closes with %s and returns the focus to the trigger', (_way, close) => {
    mockSheetViewport(true);
    const onCardEvent = vi.fn();
    render(<Card onCardEvent={onCardEvent} />);
    openMenu();
    onCardEvent.mockClear();

    close();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    expect(onCardEvent).not.toHaveBeenCalled();
  });

  it('closes, runs the item, and the dialog it opens gives the focus back to the trigger', () => {
    mockSheetViewport(true);
    const onSelect = vi.fn();
    render(<Card onSelect={onSelect} />);
    openMenu();

    fireEvent.click(screen.getByRole('button', { name: 'Detalhes' }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Obra inventada' })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Detalhes' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('closes when the window leaves the sheet layout', () => {
    const resizeTo = mockSheetViewport(true);
    render(<Card />);
    openMenu();

    resizeTo(false);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });
});

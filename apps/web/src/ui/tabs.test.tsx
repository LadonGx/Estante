import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tabs } from './tabs';

const ITEMS = [
  { id: 'tudo', label: 'Tudo' },
  { id: 'mangas', label: 'Mangás' },
  { id: 'livros', label: 'Livros' },
];

function ControlledTabs() {
  const [value, setValue] = useState('tudo');
  return (
    <Tabs
      items={ITEMS}
      value={value}
      onChange={setValue}
      aria-label="Categorias da biblioteca"
      idPrefix="lib"
    />
  );
}

describe('Tabs', () => {
  it('exposes tablist semantics, ids, aria-controls, aria-selected, and roving tabIndex', () => {
    render(<ControlledTabs />);

    expect(screen.getByRole('tablist', { name: 'Categorias da biblioteca' })).toBeInTheDocument();

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);

    expect(tabs[0]).toHaveAttribute('id', 'lib-tab-tudo');
    expect(tabs[0]).toHaveAttribute('aria-controls', 'lib-panel-tudo');
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveAttribute('tabindex', '0');

    expect(tabs[1]).toHaveAttribute('id', 'lib-tab-mangas');
    expect(tabs[1]).toHaveAttribute('aria-controls', 'lib-panel-mangas');
    expect(tabs[1]).toHaveAttribute('aria-selected', 'false');
    expect(tabs[1]).toHaveAttribute('tabindex', '-1');

    expect(tabs[2]).toHaveAttribute('aria-selected', 'false');
    expect(tabs[2]).toHaveAttribute('tabindex', '-1');
  });

  it('moves selection and focus with ArrowRight/ArrowLeft wrapping and Home/End', () => {
    render(<ControlledTabs />);

    const [tudo, mangas, livros] = screen.getAllByRole('tab');
    expect(tudo).toBeDefined();
    expect(mangas).toBeDefined();
    expect(livros).toBeDefined();

    tudo!.focus();
    fireEvent.keyDown(tudo!, { key: 'ArrowRight' });
    expect(mangas).toHaveFocus();
    expect(mangas).toHaveAttribute('aria-selected', 'true');
    expect(mangas).toHaveAttribute('tabindex', '0');
    expect(tudo).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(mangas!, { key: 'ArrowRight' });
    expect(livros).toHaveFocus();
    expect(livros).toHaveAttribute('aria-selected', 'true');

    // Wrap from last to first
    fireEvent.keyDown(livros!, { key: 'ArrowRight' });
    expect(tudo).toHaveFocus();
    expect(tudo).toHaveAttribute('aria-selected', 'true');

    // Wrap from first to last
    fireEvent.keyDown(tudo!, { key: 'ArrowLeft' });
    expect(livros).toHaveFocus();
    expect(livros).toHaveAttribute('aria-selected', 'true');

    // Home and End
    fireEvent.keyDown(livros!, { key: 'Home' });
    expect(tudo).toHaveFocus();
    expect(tudo).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(tudo!, { key: 'End' });
    expect(livros).toHaveFocus();
    expect(livros).toHaveAttribute('aria-selected', 'true');
  });
});

describe('Tabs that do not fit', () => {
  const scrollTo = vi.fn();

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    scrollTo.mockReset();
    delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  });

  /** A list 200 px wide with tabs of 100 px, side by side. */
  function stubLayout(reducedMotion: boolean): void {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.getAttribute('role') === 'tablist') {
        return DOMRect.fromRect({ x: 0, width: 200 });
      }
      const index = ITEMS.findIndex((item) => item.label === this.textContent);
      // After the 4 px of padding of the list.
      return DOMRect.fromRect({ x: 4 + index * 100, width: 100 });
    });
    HTMLElement.prototype.scrollTo = scrollTo;
    vi.stubGlobal('matchMedia', () => ({ matches: !reducedMotion }));
  }

  it('brings the selected tab into view on mount, without animation', () => {
    stubLayout(false);
    render(<Tabs items={ITEMS} value="livros" onChange={() => {}} aria-label="Abas" />);

    expect(scrollTo).toHaveBeenLastCalledWith({ left: 108, behavior: 'auto' });
  });

  it.each([
    ['smoothly', false, 'smooth'],
    ['at once with reduced motion', true, 'auto'],
  ])('follows a new selection %s', (_case, reducedMotion, behavior) => {
    stubLayout(reducedMotion);
    render(<ControlledTabs />);
    expect(scrollTo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('tab', { name: 'Livros' }));

    expect(scrollTo).toHaveBeenLastCalledWith({ left: 108, behavior });
  });
});

import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Router, type Location, type Navigator, type To } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEARCH_LABEL } from '../constants/labels';
import { SearchField } from './search-field';
import { mockViewport, renderApp } from './test-utils';

beforeEach(() => {
  window.localStorage.clear();
  mockViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function getSearchInput(): HTMLInputElement {
  return screen.getByRole('searchbox', { name: SEARCH_LABEL });
}

describe('SearchField on the library route', () => {
  it('typing updates q, keeps aba and replaces the history entry', async () => {
    const router = await renderApp('/?aba=manga');
    const input = getSearchInput();

    fireEvent.change(input, { target: { value: 'mangá' } });

    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe('?aba=manga&q=mang%C3%A1');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(input).toHaveValue('mangá');
  });

  it('shows the current q and clearing removes it', async () => {
    const router = await renderApp('/?aba=book&q=manga');
    const input = getSearchInput();
    expect(input).toHaveValue('manga');

    fireEvent.change(input, { target: { value: '' } });

    expect(router.state.location.search).toBe('?aba=book');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(input).toHaveValue('');
  });

  it('follows q when it changes from outside', async () => {
    const router = await renderApp('/?q=antigo');
    const input = getSearchInput();
    expect(input).toHaveValue('antigo');

    await act(async () => {
      await router.navigate('/?q=novo');
    });

    expect(input).toHaveValue('novo');
  });

  it('follows the logo link back to the empty library', async () => {
    const router = await renderApp('/?q=antigo');
    const input = getSearchInput();
    expect(input).toHaveValue('antigo');

    fireEvent.click(screen.getByRole('link', { name: 'Estante' }));

    expect(router.state.location.search).toBe('');
    expect(input).toHaveValue('');
  });
});

describe('SearchField on other routes', () => {
  it('typing does not navigate', async () => {
    const router = await renderApp('/historico');
    const input = getSearchInput();

    fireEvent.change(input, { target: { value: 'manga' } });

    expect(router.state.location.pathname).toBe('/historico');
    expect(router.state.location.search).toBe('');
    expect(input).toHaveValue('manga');
  });

  it('Enter navigates to the library with q and keeps focus in the field', async () => {
    const router = await renderApp('/historico');
    const input = getSearchInput();
    input.focus();

    fireEvent.change(input, { target: { value: 'mangá' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe('?q=mang%C3%A1');
    expect(document.activeElement).toBe(input);
  });

  it('Enter with an empty term goes to the library without q', async () => {
    const router = await renderApp('/historico');

    fireEvent.keyDown(getSearchInput(), { key: 'Enter' });

    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe('');
  });

  it('does not bring the submitted term back when returning to the route', async () => {
    const router = await renderApp('/historico');

    fireEvent.change(getSearchInput(), { target: { value: 'mangá' } });
    fireEvent.keyDown(getSearchInput(), { key: 'Enter' });
    expect(router.state.location.search).toBe('?q=mang%C3%A1');
    expect(getSearchInput()).toHaveValue('mangá');

    // Clear the library search, then go back to where the term was typed.
    fireEvent.change(getSearchInput(), { target: { value: '' } });
    expect(router.state.location.search).toBe('');

    await act(async () => {
      await router.navigate('/historico');
    });

    expect(getSearchInput()).toHaveValue('');
  });

  it('drops an unsubmitted draft after visiting another route and coming back', async () => {
    const router = await renderApp('/historico');

    fireEvent.change(getSearchInput(), { target: { value: 'rascunho' } });
    expect(getSearchInput()).toHaveValue('rascunho');

    await act(async () => {
      await router.navigate('/configuracoes');
    });
    await act(async () => {
      await router.navigate('/historico');
    });

    expect(getSearchInput()).toHaveValue('');
  });
});

describe('SearchField with delayed router updates', () => {
  function toLocation(to: To, state: unknown, key: string): Location {
    const raw = typeof to === 'string' ? to : `${to.pathname ?? '/'}${to.search ?? ''}`;
    const url = new URL(raw, 'http://estante.local');
    return {
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
      state: state ?? null,
      key,
    };
  }

  function renderDelayedSearch(initial = '/') {
    let keyCounter = 1;
    let commitLocation!: (next: Location) => void;
    const pending: Location[] = [];

    const navigator: Navigator = {
      createHref: (to) => (typeof to === 'string' ? to : `${to.pathname ?? ''}${to.search ?? ''}`),
      go: vi.fn(),
      push: (to, state) => {
        pending.push(toLocation(to, state, `k${++keyCounter}`));
      },
      replace: (to, state) => {
        pending.push(toLocation(to, state, `k${++keyCounter}`));
      },
    };

    function Harness() {
      const [location, setLocation] = useState<Location>(() => toLocation(initial, null, 'k0'));
      commitLocation = setLocation;
      return (
        <Router location={location} navigator={navigator}>
          <SearchField />
        </Router>
      );
    }

    render(<Harness />);
    const input = getSearchInput();

    return {
      input,
      pending,
      flushNext() {
        const next = pending.shift();
        if (!next) throw new Error('No pending navigation to flush');
        act(() => commitLocation(next));
      },
      flushLatest() {
        const next = pending.at(-1);
        pending.length = 0;
        if (!next) throw new Error('No pending navigation to flush');
        act(() => commitLocation(next));
      },
      navigateExternal(to: string, state: unknown = null) {
        pending.length = 0;
        act(() => commitLocation(toLocation(to, state, `ext-${++keyCounter}`)));
      },
    };
  }

  function typeAt(input: HTMLInputElement, index: number, char: string): void {
    const next = input.value.slice(0, index) + char + input.value.slice(index);
    input.setSelectionRange(index, index);
    fireEvent.change(input, { target: { value: next, selectionStart: index + char.length } });
    input.setSelectionRange(index + char.length, index + char.length);
  }

  it('keeps the caret and typed letters when inserting in the middle of a word', () => {
    const { input, flushLatest } = renderDelayedSearch('/?q=neblina');
    expect(input).toHaveValue('neblina');

    typeAt(input, 0, 'a');
    expect(input).toHaveValue('aneblina');
    expect(input.selectionStart).toBe(1);

    typeAt(input, 1, 'b');
    expect(input).toHaveValue('abneblina');
    expect(input.selectionStart).toBe(2);

    typeAt(input, 2, 'c');
    expect(input).toHaveValue('abcneblina');
    expect(input.selectionStart).toBe(3);

    flushLatest();
    expect(input).toHaveValue('abcneblina');
    expect(input.selectionStart).toBe(3);
  });

  it('does not lose letters on fast input when older router echoes arrive late', () => {
    const { input, flushNext } = renderDelayedSearch('/');

    fireEvent.change(input, { target: { value: 'n' } });
    fireEvent.change(input, { target: { value: 'ne' } });
    fireEvent.change(input, { target: { value: 'neb' } });

    expect(input).toHaveValue('neb');
    flushNext();
    expect(input).toHaveValue('neb');
    flushNext();
    expect(input).toHaveValue('neb');
    flushNext();
    expect(input).toHaveValue('neb');
  });

  it('clears the field on Limpar busca even after typing a, deleting it before router catch-up, and typing a again', () => {
    const { input, flushLatest, navigateExternal } = renderDelayedSearch('/');

    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.change(input, { target: { value: '' } });
    flushLatest();
    expect(input).toHaveValue('');

    fireEvent.change(input, { target: { value: 'a' } });
    flushLatest();
    expect(input).toHaveValue('a');

    // External clear (such as Limpar busca).
    navigateExternal('/');
    expect(input).toHaveValue('');
  });

  it('also clears on Limpar busca when a -> empty -> a happen in one burst before any commit', () => {
    const { input, flushLatest, navigateExternal } = renderDelayedSearch('/');

    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.change(input, { target: { value: 'a' } });
    flushLatest();
    expect(input).toHaveValue('a');

    navigateExternal('/');
    expect(input).toHaveValue('');
  });

  it.each([
    ['', 'neblina', '/'],
    ['neblina', '', '/?aba=manga&q=neblina'],
  ])('goes back to "%s" when a link wins over "%s", not yet in the address', (q, typed, link) => {
    const { input, navigateExternal } = renderDelayedSearch(q === '' ? '/' : `/?q=${q}`);

    fireEvent.change(input, { target: { value: typed } });
    navigateExternal(link);
    expect(input).toHaveValue(q);
  });

  it('drops pending echoes on a route change and follows Back afterwards', () => {
    const { input, navigateExternal } = renderDelayedSearch('/');

    fireEvent.change(input, { target: { value: 'neblina' } });
    expect(input).toHaveValue('neblina');

    // Leave the library before the router committed the echo.
    navigateExternal('/historico');
    expect(input).toHaveValue('');

    // Returning via Back to an earlier search replaces the field.
    navigateExternal('/?q=antigo');
    expect(input).toHaveValue('antigo');

    // External clear still works cleanly.
    navigateExternal('/');
    expect(input).toHaveValue('');
  });

  it('follows browser Back to a previous search entry created by SearchField', async () => {
    const router = await renderApp('/?q=antigo');
    const input = getSearchInput();
    expect(input).toHaveValue('antigo');

    await act(async () => {
      await router.navigate('/?aba=manga&q=antigo');
    });
    fireEvent.change(input, { target: { value: 'novo' } });
    expect(input).toHaveValue('novo');

    await act(async () => {
      await router.navigate(-1);
    });
    expect(input).toHaveValue('antigo');
  });
});

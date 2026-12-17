import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEARCH_LABEL } from '../constants/labels';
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

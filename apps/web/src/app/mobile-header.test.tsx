import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEARCH_LABEL, SEARCH_LABELS } from '../constants/labels';
import { mockViewport, renderApp } from './test-utils';

beforeEach(() => {
  window.localStorage.clear();
  mockViewport(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function getMagnifier(): HTMLButtonElement {
  return screen.getByRole('button', { name: SEARCH_LABELS.open });
}

function getSearchInput(): HTMLInputElement {
  return screen.getByRole('searchbox', { name: SEARCH_LABEL });
}

function getCloseButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: SEARCH_LABELS.close });
}

describe('MobileHeader search', () => {
  it('opens on magnifier click with focus, updates q keeping aba, and closes via Fechar returning focus', async () => {
    const router = await renderApp('/?aba=document');

    expect(screen.getByRole('link', { name: 'Estante' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configurações' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: SEARCH_LABEL })).not.toBeInTheDocument();

    fireEvent.click(getMagnifier());

    const input = getSearchInput();
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole('link', { name: 'Estante' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Configurações' })).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'neblina' } });
    expect(router.state.location.search).toBe('?aba=document&q=neblina');
    expect(input).toHaveValue('neblina');

    // Backspacing to empty keeps the field open while typing.
    fireEvent.change(input, { target: { value: '' } });
    expect(router.state.location.search).toBe('?aba=document');
    expect(getSearchInput()).toBeInTheDocument();

    fireEvent.change(getSearchInput(), { target: { value: 'cobre' } });
    expect(router.state.location.search).toBe('?aba=document&q=cobre');

    fireEvent.click(getCloseButton());

    expect(router.state.location.search).toBe('?aba=document');
    expect(screen.queryByRole('searchbox', { name: SEARCH_LABEL })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(getMagnifier());
  });

  it('closes on Escape, clears q keeping aba, and returns focus to the magnifier', async () => {
    const router = await renderApp('/?aba=manga');

    fireEvent.click(getMagnifier());
    const input = getSearchInput();
    fireEvent.change(input, { target: { value: 'crônicas' } });
    expect(router.state.location.search).toBe('?aba=manga&q=cr%C3%B4nicas');

    fireEvent.keyDown(input, { key: 'Escape' });

    expect(router.state.location.search).toBe('?aba=manga');
    expect(screen.queryByRole('searchbox', { name: SEARCH_LABEL })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(getMagnifier());
  });

  it.each(['Back', 'a link'])('closes when %s leaves the search on the same page', async (way) => {
    const router = await renderApp('/');
    await act(async () => {
      await router.navigate('/?aba=manga');
    });
    fireEvent.click(getMagnifier());
    fireEvent.change(getSearchInput(), { target: { value: 'neblina' } });
    expect(router.state.location.search).toBe('?aba=manga&q=neblina');

    await act(async () => {
      if (way === 'Back') await router.navigate(-1);
      else await router.navigate('/');
    });

    expect(router.state.location.search).toBe('');
    expect(screen.queryByRole('searchbox', { name: SEARCH_LABEL })).not.toBeInTheDocument();
    expect(getMagnifier()).toBeInTheDocument();
  });

  it('stays open without stealing focus when loaded or revisited with q in the URL', async () => {
    const router = await renderApp('/?aba=book&q=silencio');

    const input = getSearchInput();
    expect(input).toHaveValue('silencio');
    expect(document.activeElement).not.toBe(input);

    // Navigating away to a route without q closes the field; returning with q reopens it without stealing focus.
    await act(async () => {
      await router.navigate('/novos');
    });
    expect(screen.queryByRole('searchbox', { name: SEARCH_LABEL })).not.toBeInTheDocument();

    await act(async () => {
      await router.navigate(-1);
    });
    const reopened = getSearchInput();
    expect(reopened).toHaveValue('silencio');
    expect(document.activeElement).not.toBe(reopened);

    // Pressing Escape on Fechar also clears q and returns focus to the magnifier.
    const closeButton = getCloseButton();
    closeButton.focus();
    fireEvent.keyDown(closeButton, { key: 'Escape' });

    expect(router.state.location.search).toBe('?aba=book');
    expect(screen.queryByRole('searchbox', { name: SEARCH_LABEL })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(getMagnifier());
  });

  it('outside Biblioteca: Enter goes to Biblioteca with the term, and closing drops the draft', async () => {
    const router = await renderApp('/novos');

    fireEvent.click(getMagnifier());
    fireEvent.change(getSearchInput(), { target: { value: 'rascunho' } });
    expect(router.state.location.pathname).toBe('/novos');

    // Closing outside Biblioteca drops the draft and returns focus to the magnifier.
    fireEvent.click(getCloseButton());
    expect(router.state.location.pathname).toBe('/novos');
    expect(document.activeElement).toBe(getMagnifier());

    fireEvent.click(getMagnifier());
    const input = getSearchInput();
    expect(input).toHaveValue('');
    expect(document.activeElement).toBe(input);

    // Enter navigates to Biblioteca with q and keeps the field open with the submitted term.
    fireEvent.change(input, { target: { value: 'horizonte' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe('?q=horizonte');
    expect(getSearchInput()).toHaveValue('horizonte');
    expect(document.activeElement).toBe(getSearchInput());
  });
});

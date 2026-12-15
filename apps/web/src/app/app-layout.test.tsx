import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockViewport, renderApp } from './test-utils';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('layout by viewport', () => {
  it('desktop: shows the top bar and no bottom nav', () => {
    mockViewport(true);
    renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    expect(within(nav).getByRole('link', { name: 'Biblioteca' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('button', { name: 'Ler' })).toBeInTheDocument();
    for (const name of ['Novos', 'Histórico', 'Importar']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Estante' })).toHaveAttribute('href', '/');
    expect(screen.getByLabelText('Buscar na biblioteca…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configurações' })).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Navegação inferior' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Barra lateral' })).not.toBeInTheDocument();
  });

  it('mobile: shows the header and bottom nav and no top bar', () => {
    mockViewport(false);
    renderApp('/novos');

    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ler' })).not.toBeInTheDocument();

    const bottom = screen.getByRole('navigation', { name: 'Navegação inferior' });
    expect(within(bottom).getAllByRole('link')).toHaveLength(4);
    expect(within(bottom).getByRole('link', { name: 'Novos' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(bottom).getByRole('link', { name: 'Biblioteca' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(screen.getByRole('link', { name: 'Estante' })).toBeInTheDocument();
    expect(screen.getByLabelText('Buscar na biblioteca…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configurações' })).toBeInTheDocument();
  });

  it('desktop with the sidebar setting: renders the sidebar instead of the top bar', () => {
    window.localStorage.setItem('estante:sidebar', 'true');
    mockViewport(true);
    renderApp('/historico');

    const sidebar = screen.getByRole('navigation', { name: 'Barra lateral' });
    expect(within(sidebar).getByRole('link', { name: 'Histórico' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    for (const name of ['Mangás', 'HQs', 'Livros', 'PDFs']) {
      expect(within(sidebar).getByRole('link', { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Navegação inferior' }),
    ).not.toBeInTheDocument();
  });

  it('mobile ignores the sidebar setting', () => {
    window.localStorage.setItem('estante:sidebar', 'true');
    mockViewport(false);
    renderApp('/');

    expect(screen.queryByRole('navigation', { name: 'Barra lateral' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Navegação inferior' })).toBeInTheDocument();
  });

  it('marks the settings button as the current page on /configuracoes', () => {
    mockViewport(true);
    renderApp('/configuracoes');
    expect(screen.getByRole('button', { name: 'Configurações' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

describe('reader route', () => {
  it.each([true, false])('has no global navigation (desktop: %s)', (desktop) => {
    window.localStorage.setItem('estante:sidebar', 'true');
    mockViewport(desktop);
    renderApp('/ler/123');

    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Buscar na biblioteca…')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Configurações' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para a Biblioteca' })).toHaveAttribute(
      'href',
      '/',
    );
  });
});

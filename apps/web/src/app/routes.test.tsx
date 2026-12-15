import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES, libraryKindPath, readerPath, workPath } from './routes';
import { mockViewport, renderApp } from './test-utils';

beforeEach(() => {
  window.localStorage.clear();
  mockViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('path builders', () => {
  it('builds paths from ids and kinds', () => {
    expect(workPath('abc')).toBe('/obra/abc');
    expect(readerPath('123')).toBe('/ler/123');
    expect(libraryKindPath('manga')).toBe('/?tipo=manga');
    expect(libraryKindPath('document')).toBe('/?tipo=document');
    expect(ROUTES.settings).toBe('/configuracoes');
  });
});

describe('placeholder pages', () => {
  it.each([
    ['/', 'Biblioteca'],
    ['/novos', 'Novos'],
    ['/historico', 'Histórico'],
    ['/importar', 'Importar'],
    ['/obra/abc', 'Obra'],
    ['/configuracoes', 'Configurações'],
    ['/ler/123', 'Leitor'],
  ])('%s renders the "%s" heading', (path, heading) => {
    renderApp(path);
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
  });

  it('renders "Página não encontrada" for an unknown path, with a link home', () => {
    renderApp('/nao-existe');
    expect(screen.getByRole('heading', { name: 'Página não encontrada' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir para a Biblioteca' })).toHaveAttribute('href', '/');
    // The shell is still there on a 404.
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
  });
});

describe('Ler menu', () => {
  it.each([
    ['Mangás', 'manga'],
    ['HQs', 'comic'],
    ['Livros', 'book'],
    ['PDFs', 'document'],
  ])('"%s" navigates to /?tipo=%s', (label, kind) => {
    const router = renderApp('/novos');
    fireEvent.click(screen.getByRole('button', { name: 'Ler' }));
    fireEvent.click(screen.getByRole('menuitem', { name: label }));

    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe(`?tipo=${kind}`);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('navigation', () => {
  it('keeps the top bar mounted when the route changes', () => {
    renderApp('/');
    const nav = screen.getByRole('navigation', { name: 'Principal' });

    fireEvent.click(screen.getByRole('link', { name: 'Importar' }));

    expect(screen.getByRole('heading', { level: 1, name: 'Importar' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBe(nav);
  });

  it('opens settings from the settings button', () => {
    const router = renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    expect(router.state.location.pathname).toBe('/configuracoes');
  });
});

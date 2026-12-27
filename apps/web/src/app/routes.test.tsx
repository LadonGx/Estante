import { defaultWorkFields, toSortTitle, type FileFormat } from '@estante/shared';
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDbForTests } from '../data/db';
import { workFileRepo, workRepo } from '../data/repos';
import { ROUTES, libraryKindPath, readerPath, workPath, type LibraryKind } from './routes';
import { mockViewport, renderApp } from './test-utils';

beforeEach(async () => {
  window.localStorage.clear();
  await resetDbForTests();
  mockViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('path builders', () => {
  it('builds paths from ids and kinds', async () => {
    expect(workPath('abc')).toBe('/obra/abc');
    expect(readerPath('123')).toBe('/ler/123');
    expect(libraryKindPath('manga')).toBe('/?aba=manga');
    expect(libraryKindPath('document')).toBe('/?aba=document');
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
  ])('%s renders the "%s" heading', async (path, heading) => {
    await renderApp(path);
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
  });

  it('renders the reader not-found state for an unknown file, outside the app shell', async () => {
    await renderApp('/ler/123');
    expect(
      screen.getByRole('heading', { name: 'Arquivo não encontrado ou removido' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para a Biblioteca' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
  });

  it('renders "Página não encontrada" for an unknown path, with a link home', async () => {
    await renderApp('/nao-existe');
    expect(screen.getByRole('heading', { name: 'Página não encontrada' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir para a Biblioteca' })).toHaveAttribute('href', '/');
    // The shell is still there on a 404.
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
  });
});

describe('aba links', () => {
  it.each<[LibraryKind, string]>([
    ['manga', 'Mangás'],
    ['comic', 'HQs'],
    ['book', 'Livros'],
    ['document', 'Documentos'],
  ])('/?aba=%s opens Biblioteca with the "%s" tab active', async (kind, label) => {
    const work = await workRepo.create({
      ...defaultWorkFields(),
      title: 'Obra de Teste',
      sortTitle: toSortTitle('Obra de Teste'),
      seriesKey: null,
      kind,
      authors: [],
      description: null,
      genres: [],
      year: null,
      coverKey: null,
      lastReadAt: null,
      hiddenFromHistoryAt: null,
      source: { type: 'local' },
    });
    const format: FileFormat = kind === 'book' ? 'epub' : kind === 'document' ? 'pdf' : 'cbz';
    const hash = '0'.repeat(64);
    await workFileRepo.create({
      workId: work.id,
      fileName: `obra.${format}`,
      format,
      originalFormat: format,
      sizeBytes: 512,
      sourceSha256: hash,
      sha256: hash,
      storageKey: `files/${work.id}.${format}`,
      coverKey: null,
      label: 'Obra de Teste',
      title: null,
      number: null,
      volume: null,
      sortIndex: 1,
      pageCount: format === 'epub' ? null : 20,
      importedAt: '2026-01-01T00:00:00.000Z',
    });

    const router = await renderApp(libraryKindPath(kind));

    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe(`?aba=${kind}`);
    expect(screen.getByRole('link', { name: 'Biblioteca' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await screen.findByRole('tab', { name: label })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});

describe('navigation', () => {
  it('keeps the top bar mounted when the route changes', async () => {
    await renderApp('/');
    const nav = screen.getByRole('navigation', { name: 'Principal' });

    fireEvent.click(screen.getByRole('link', { name: 'Importar' }));

    expect(screen.getByRole('heading', { level: 1, name: 'Importar' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBe(nav);
  });

  it('opens settings from the settings button', async () => {
    const router = await renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    expect(router.state.location.pathname).toBe('/configuracoes');
  });
});

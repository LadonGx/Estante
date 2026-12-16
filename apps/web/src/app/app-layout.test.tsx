import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDbForTests } from '../data/db';
import { appSettingsRepo } from '../data/repos/app-settings-repo';
import { mockViewport, renderApp } from './test-utils';

beforeEach(async () => {
  window.localStorage.clear();
  await resetDbForTests();
});

async function seedSidebarSetting(): Promise<void> {
  await appSettingsRepo.createIfMissing({
    theme: 'matte',
    sidebar: true,
    gridDensity: 'comfortable',
    showContinueReading: true,
  });
}

/** Lets the live query of the settings deliver its first result. */
async function settled(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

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

  it('desktop with the sidebar setting: renders the sidebar instead of the top bar', async () => {
    await seedSidebarSetting();
    mockViewport(true);
    renderApp('/historico');

    const sidebar = await screen.findByRole('navigation', { name: 'Barra lateral' });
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

  it('mobile ignores the sidebar setting', async () => {
    await seedSidebarSetting();
    mockViewport(false);
    renderApp('/');
    await settled();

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
  it.each([true, false])('has no global navigation (desktop: %s)', async (desktop) => {
    await seedSidebarSetting();
    mockViewport(desktop);
    renderApp('/ler/123');
    await settled();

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

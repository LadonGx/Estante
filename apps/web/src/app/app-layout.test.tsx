import { DEFAULT_APP_SETTINGS } from '@estante/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initAppSettings } from '../data/app-settings-init';
import { resetDbForTests } from '../data/db';
import { appSettingsRepo, resetAppSettingsCacheForTests } from '../data/repos/app-settings-repo';
import { mockViewport, renderApp, renderAppNow } from './test-utils';

beforeEach(async () => {
  window.localStorage.clear();
  await resetDbForTests();
});

async function seedAppSettings(sidebar: boolean): Promise<void> {
  await appSettingsRepo.createIfMissing({
    ...DEFAULT_APP_SETTINGS,
    theme: 'matte',
    sidebar,
    gridDensity: 'comfortable',
    showContinueReading: true,
    librarySort: 'title',
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('layout by viewport', () => {
  it('desktop: shows the top bar without Ler and no bottom nav', async () => {
    mockViewport(true);
    await renderApp('/');

    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    const navLinks = within(nav).getAllByRole('link');
    expect(navLinks.map((link) => link.textContent)).toEqual(['Biblioteca', 'Novos', 'Histórico']);
    expect(within(nav).getByRole('link', { name: 'Biblioteca' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.queryByRole('button', { name: 'Ler' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Estante' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('searchbox', { name: 'Buscar na biblioteca' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Importar' })).toHaveAttribute('href', '/importar');
    expect(screen.getByRole('button', { name: 'Configurações' })).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Navegação inferior' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Barra lateral' })).not.toBeInTheDocument();
  });

  it('desktop: marks Importar and Configurações as active on their own pages', async () => {
    mockViewport(true);
    const router = await renderApp('/importar');

    expect(screen.getByRole('link', { name: 'Importar' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Configurações' })).not.toHaveAttribute(
      'aria-current',
    );

    await act(async () => {
      await router.navigate('/configuracoes');
    });

    expect(screen.getByRole('button', { name: 'Configurações' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Importar' })).not.toHaveAttribute('aria-current');
  });

  it('mobile: shows the header with logo, magnifier and settings, and the bottom nav', async () => {
    mockViewport(false);
    await renderApp('/novos');

    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ler' })).not.toBeInTheDocument();

    const bottom = screen.getByRole('navigation', { name: 'Navegação inferior' });
    const bottomLinks = within(bottom).getAllByRole('link');
    expect(bottomLinks.map((link) => link.textContent)).toEqual([
      'Biblioteca',
      'Novos',
      'Histórico',
      'Importar',
    ]);
    expect(within(bottom).getByRole('link', { name: 'Novos' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(bottom).getByRole('link', { name: 'Biblioteca' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(screen.getByRole('link', { name: 'Estante' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buscar' })).toBeInTheDocument();
    expect(
      screen.queryByRole('searchbox', { name: 'Buscar na biblioteca' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configurações' })).toBeInTheDocument();
  });

  it('desktop with the sidebar setting: renders sidebar items in order and puts search above content', async () => {
    await seedAppSettings(true);
    mockViewport(true);
    await renderApp('/historico');

    const sidebar = await screen.findByRole('navigation', { name: 'Barra lateral' });
    const sidebarLinks = within(sidebar).getAllByRole('link');
    expect(sidebarLinks.map((link) => link.textContent)).toEqual([
      'Biblioteca',
      'Novos',
      'Histórico',
      'Importar',
      'Configurações',
    ]);
    expect(within(sidebar).getByRole('link', { name: 'Histórico' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    for (const removed of ['Ler', 'Mangás', 'HQs', 'Livros', 'Documentos']) {
      expect(within(sidebar).queryByText(removed)).not.toBeInTheDocument();
    }

    const aside = screen.getByRole('complementary');
    expect(
      within(aside).queryByRole('searchbox', { name: 'Buscar na biblioteca' }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('main')).getByRole('searchbox', { name: 'Buscar na biblioteca' }),
    ).toBeInTheDocument();

    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Navegação inferior' }),
    ).not.toBeInTheDocument();
  });

  it('desktop with the sidebar setting: marks Configurações active in the sidebar on /configuracoes', async () => {
    await seedAppSettings(true);
    mockViewport(true);
    await renderApp('/configuracoes');

    const sidebar = await screen.findByRole('navigation', { name: 'Barra lateral' });
    expect(within(sidebar).getByRole('link', { name: 'Configurações' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('desktop renders the top bar on the first render after initAppSettings (reload)', async () => {
    await seedAppSettings(false);
    // Simulate a page reload: clear the in-memory cache, then run startup's initAppSettings.
    resetAppSettingsCacheForTests();
    await initAppSettings();
    mockViewport(true);
    renderAppNow('/');

    const main = screen.getByRole('main');
    expect(main.parentElement).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Barra lateral' })).not.toBeInTheDocument();
  });

  it('desktop renders the sidebar on the first render after initAppSettings (reload)', async () => {
    await seedAppSettings(true);
    resetAppSettingsCacheForTests();
    await initAppSettings();
    mockViewport(true);
    renderAppNow('/');

    const main = screen.getByRole('main');
    expect(main.parentElement).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('navigation', { name: 'Barra lateral' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
  });

  it('desktop with the sidebar setting never shows the top bar when settings are not cached yet', async () => {
    await seedAppSettings(true);
    // Simulates a mount without a cached row (e.g. if initAppSettings failed before the router).
    resetAppSettingsCacheForTests();
    mockViewport(true);
    renderAppNow('/');

    // First render, before the settings query resolves: no shell yet, and no top bar to swap out.
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Barra lateral' })).not.toBeInTheDocument();

    expect(await screen.findByRole('navigation', { name: 'Barra lateral' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
  });

  it('mobile ignores the sidebar setting', async () => {
    await seedAppSettings(true);
    mockViewport(false);
    await renderApp('/');

    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: 'Navegação inferior' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('navigation', { name: 'Barra lateral' })).not.toBeInTheDocument();
  });
});

describe('reader route', () => {
  it.each([true, false])('has no global navigation (desktop: %s)', async (desktop) => {
    await seedAppSettings(true);
    mockViewport(desktop);
    await renderApp('/ler/123');

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Voltar para a Biblioteca' })).toHaveAttribute(
        'href',
        '/',
      );
    });
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Buscar na biblioteca')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Configurações' })).not.toBeInTheDocument();
  });

  it('sets data-toast-area="reader" on documentElement while mounted and removes it on unmount', async () => {
    mockViewport(true);
    const router = await renderApp('/ler/123');
    expect(document.documentElement.dataset.toastArea).toBe('reader');

    await act(async () => {
      await router.navigate('/');
    });
    expect(document.documentElement.dataset.toastArea).toBeUndefined();
  });
});

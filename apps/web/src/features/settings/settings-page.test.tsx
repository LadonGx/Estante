import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockViewport, renderApp } from '../../app/test-utils';
import { resetDbForTests } from '../../data/db';
import { appSettingsRepo } from '../../data/repos/app-settings-repo';

beforeEach(async () => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  await resetDbForTests();
  mockViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SettingsPage', () => {
  it('shows the three themes with the current one checked', async () => {
    await renderApp('/configuracoes');
    expect(screen.getByRole('heading', { level: 1, name: 'Configurações' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Aparência' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Biblioteca' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Armazenamento' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Dark Matte' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'OLED' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Claro' })).not.toBeChecked();
  });

  it('choosing OLED updates data-theme, Dexie and the localStorage mirror', async () => {
    await renderApp('/configuracoes');
    fireEvent.click(screen.getByRole('radio', { name: 'OLED' }));
    expect(document.documentElement.dataset.theme).toBe('oled');
    expect(screen.getByRole('radio', { name: 'OLED' })).toBeChecked();

    await waitFor(() => expect(window.localStorage.getItem('estante:theme')).toBe('oled'));
    expect((await appSettingsRepo.get())?.theme).toBe('oled');
  });

  it('toggling the sidebar persists and swaps the top bar for the sidebar', async () => {
    await renderApp('/configuracoes');
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: /Mostrar barra lateral/ }));

    await waitFor(() =>
      expect(screen.getByRole('switch', { name: /Mostrar barra lateral/ })).toBeChecked(),
    );
    expect((await appSettingsRepo.get())?.sidebar).toBe(true);
    // The layout has its own live query: it may re-render a tick after the switch does.
    expect(await screen.findByRole('navigation', { name: 'Barra lateral' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('switch', { name: /Mostrar barra lateral/ }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.sidebar).toBe(false));
    expect(await screen.findByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('navigation', { name: 'Barra lateral' })).not.toBeInTheDocument(),
    );
  });

  it('saves "Continuar lendo" and the grid density', async () => {
    await appSettingsRepo.createIfMissing({
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });
    await renderApp('/configuracoes');

    const continueSwitch = screen.getByRole('switch', { name: /Mostrar .*Continuar lendo/ });
    await waitFor(() => expect(continueSwitch).toBeEnabled());
    expect(continueSwitch).toBeChecked();

    fireEvent.click(continueSwitch);
    await waitFor(async () =>
      expect((await appSettingsRepo.get())?.showContinueReading).toBe(false),
    );
    await waitFor(() => expect(continueSwitch).not.toBeChecked());

    fireEvent.click(screen.getByRole('radio', { name: 'Compacta' }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.gridDensity).toBe('compact'));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Compacta' })).toBeChecked());
  });

  it('saves the library settings even before the settings row exists', async () => {
    await renderApp('/configuracoes');
    expect(await appSettingsRepo.get()).toBeUndefined();

    const continueSwitch = screen.getByRole('switch', { name: /Mostrar .*Continuar lendo/ });
    await waitFor(() => expect(continueSwitch).toBeEnabled());

    fireEvent.click(continueSwitch);
    await waitFor(async () =>
      expect((await appSettingsRepo.get())?.showContinueReading).toBe(false),
    );
  });
});

import { DEFAULT_APP_SETTINGS } from '@estante/shared';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockViewport, renderApp } from '../../app/test-utils';
import { FEEDBACK_LABELS } from '../../constants/labels';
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
  vi.restoreAllMocks();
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
      ...DEFAULT_APP_SETTINGS,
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

  it('shows retryable error toasts and keeps controls at saved values when settings writes fail', async () => {
    await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });
    const router = await renderApp('/configuracoes');

    // 1. "Mostrar Continuar lendo" rejects (Dexie-wrapped QuotaExceededError).
    const quotaError = Object.assign(new Error('Dexie write failed'), {
      inner: new DOMException('Disk full', 'QuotaExceededError'),
    });
    const continueSwitch = screen.getByRole('switch', { name: /Mostrar .*Continuar lendo/ });
    await waitFor(() => expect(continueSwitch).toBeEnabled());

    let spy = vi.spyOn(appSettingsRepo, 'update').mockRejectedValueOnce(quotaError);
    fireEvent.click(continueSwitch);

    expect(await screen.findByText(FEEDBACK_LABELS.showContinueFailed)).toBeInTheDocument();
    expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();
    expect(continueSwitch).toBeChecked();

    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () =>
      expect((await appSettingsRepo.get())?.showContinueReading).toBe(false),
    );
    await waitFor(() => {
      expect(continueSwitch).not.toBeChecked();
      expect(screen.queryByText(FEEDBACK_LABELS.showContinueFailed)).not.toBeInTheDocument();
    });

    // 2. Grid density rejects, reverts, and retry works even after navigating away.
    spy = vi.spyOn(appSettingsRepo, 'update').mockRejectedValueOnce(new Error('density fail'));
    fireEvent.click(screen.getByRole('radio', { name: 'Compacta' }));
    expect(await screen.findByText(FEEDBACK_LABELS.densityFailed)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Confortável' })).toBeChecked();

    spy.mockRestore();
    await act(async () => {
      await router.navigate('/');
    });
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.gridDensity).toBe('compact'));
    await waitFor(() =>
      expect(screen.queryByText(FEEDBACK_LABELS.densityFailed)).not.toBeInTheDocument(),
    );

    // 3. Navigate back: sidebar and theme failures revert and retry cleanly.
    await act(async () => {
      await router.navigate('/configuracoes');
    });
    const sidebarSwitch = await screen.findByRole('switch', { name: /Mostrar barra lateral/ });
    spy = vi.spyOn(appSettingsRepo, 'update').mockRejectedValueOnce(new Error('sidebar fail'));
    fireEvent.click(sidebarSwitch);
    expect(await screen.findByText(FEEDBACK_LABELS.sidebarFailed)).toBeInTheDocument();
    expect(sidebarSwitch).not.toBeChecked();

    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.sidebar).toBe(true));

    spy = vi.spyOn(appSettingsRepo, 'update').mockRejectedValueOnce(new Error('theme fail'));
    fireEvent.click(screen.getByRole('radio', { name: 'OLED' }));
    expect(await screen.findByText(FEEDBACK_LABELS.themeFailed)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Dark Matte' })).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe('matte');

    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.theme).toBe('oled'));
    expect(document.documentElement.dataset.theme).toBe('oled');
    expect(screen.getByRole('radio', { name: 'OLED' })).toBeChecked();
  });
});

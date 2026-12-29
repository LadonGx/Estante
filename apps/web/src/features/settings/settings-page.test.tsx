import { DEFAULT_APP_SETTINGS } from '@estante/shared';
import type { ProgressBarPosition } from '@estante/shared';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockViewport, renderApp } from '../../app/test-utils';
import { DESKTOP_QUERY } from '../../app/use-media-query';
import {
  FEEDBACK_LABELS,
  NAV_LABELS,
  PROGRESS_BAR_LABELS,
  SETTINGS_LANGUAGE_LABELS,
  SETTINGS_LABELS,
  SETTINGS_SECTION_LABELS,
  SETTINGS_THEME_LABELS,
} from '../../constants/labels';
import { resetDbForTests } from '../../data/db';
import { appSettingsRepo, resetAppSettingsCacheForTests } from '../../data/repos/app-settings-repo';
import { SETTINGS_TOAST_KEYS } from './settings-feedback';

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

const ORGANIZE_SWITCH = /Organizar pelo nome do arquivo/;
const CONTINUE_SWITCH = /Mostrar .*Continuar lendo/;
const SIDEBAR_SWITCH = new RegExp(SETTINGS_LABELS.sidebarToggle);

function mockMotion(smooth: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches:
        query === DESKTOP_QUERY
          ? true
          : query === '(prefers-reduced-motion: no-preference)'
            ? smooth
            : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

describe('SettingsPage', () => {
  it('shows the four sections in order and no removed controls', async () => {
    await renderApp('/configuracoes');
    expect(
      screen.getByRole('heading', { level: 1, name: NAV_LABELS.settings }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual([
      SETTINGS_SECTION_LABELS.metadata,
      SETTINGS_SECTION_LABELS.appearance,
      SETTINGS_SECTION_LABELS.reader,
      SETTINGS_SECTION_LABELS.storage,
    ]);
    expect(screen.getByRole('heading', { level: 2, name: 'Leitor' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: 'Biblioteca' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Compacta' })).not.toBeInTheDocument();

    const language = screen.getByRole('combobox', { name: SETTINGS_LABELS.language });
    expect(language).toHaveValue('pt-BR');
    expect(
      screen.getByRole('option', { name: SETTINGS_LANGUAGE_LABELS['pt-BR'] }),
    ).toBeInTheDocument();
    expect(screen.getByRole('option', { name: SETTINGS_LANGUAGE_LABELS.en })).toBeInTheDocument();

    expect(screen.getByRole('radio', { name: SETTINGS_THEME_LABELS.matte })).toBeChecked();
    expect(screen.getByRole('radio', { name: SETTINGS_THEME_LABELS.oled })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: SETTINGS_THEME_LABELS.light })).not.toBeChecked();
  });

  it('names each setting by its title and links the help as its description', async () => {
    await renderApp('/configuracoes');

    const language = screen.getByRole('combobox', { name: SETTINGS_LABELS.language });
    await waitFor(() => expect(language).toBeEnabled());
    expect(language).toHaveAccessibleName(SETTINGS_LABELS.language);
    expect(language).toHaveAccessibleDescription(SETTINGS_LABELS.languageHint);

    const organizeSwitch = screen.getByRole('switch', {
      name: SETTINGS_LABELS.organizeByFileName,
    });
    expect(organizeSwitch).toHaveAccessibleName(SETTINGS_LABELS.organizeByFileName);
    expect(organizeSwitch).toHaveAccessibleDescription(SETTINGS_LABELS.organizeByFileNameHint);

    const continueSwitch = screen.getByRole('switch', {
      name: SETTINGS_SECTION_LABELS.showContinueReading,
    });
    expect(continueSwitch).toHaveAccessibleName(SETTINGS_SECTION_LABELS.showContinueReading);
    expect(continueSwitch).toHaveAccessibleDescription(SETTINGS_LABELS.showContinueReadingHint);

    const sidebarSwitch = screen.getByRole('switch', { name: SETTINGS_LABELS.sidebarToggle });
    expect(sidebarSwitch).toHaveAccessibleName(SETTINGS_LABELS.sidebarToggle);
    expect(sidebarSwitch).toHaveAccessibleDescription(SETTINGS_LABELS.sidebarHint);

    const progressBarPicker = screen.getByRole('radiogroup', {
      name: PROGRESS_BAR_LABELS.title,
    });
    expect(progressBarPicker).toHaveAccessibleName(PROGRESS_BAR_LABELS.title);
    expect(progressBarPicker).toHaveAccessibleDescription(PROGRESS_BAR_LABELS.appHint);
  });

  const POSITIONS: readonly ProgressBarPosition[] = ['left', 'top', 'right', 'bottom', 'hidden'];

  function positionRadio(position: ProgressBarPosition): HTMLElement {
    return screen.getByRole('radio', { name: PROGRESS_BAR_LABELS.positions[position] });
  }

  it('saves each of the five positions and keeps it after mounting again', async () => {
    for (const position of POSITIONS) {
      cleanup();
      resetAppSettingsCacheForTests();
      await renderApp('/configuracoes');

      const radio = positionRadio(position);
      await waitFor(() => expect(radio).toBeEnabled());
      fireEvent.click(radio);
      await waitFor(() => expect(radio).toBeChecked());
      await waitFor(async () => expect((await appSettingsRepo.get())?.progressBar).toBe(position));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      cleanup();
      resetAppSettingsCacheForTests();
      await renderApp('/configuracoes');
      const reloaded = positionRadio(position);
      await waitFor(() => expect(reloaded).toBeEnabled());
      expect(reloaded).toBeChecked();
      for (const other of POSITIONS) {
        if (other !== position) expect(positionRadio(other)).not.toBeChecked();
      }
    }
  });

  it('keeps the position, shows a retryable error toast and saves on retry', async () => {
    expect(SETTINGS_TOAST_KEYS.progressBar).toBe('settings:progress-bar');
    await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });
    await renderApp('/configuracoes');

    const top = positionRadio('top');
    const bottom = positionRadio('bottom');
    await waitFor(() => expect(top).toBeEnabled());
    expect(bottom).toBeChecked();

    const spy = vi
      .spyOn(appSettingsRepo, 'update')
      .mockRejectedValueOnce(new Error('progress bar fail'));
    fireEvent.click(top);

    expect(await screen.findByText(FEEDBACK_LABELS.progressBarFailed)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(top).not.toBeChecked();
    expect(bottom).toBeChecked();
    expect((await appSettingsRepo.get())?.progressBar).toBe('bottom');

    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.progressBar).toBe('top'));
    await waitFor(() => expect(top).toBeChecked());
    await waitFor(() =>
      expect(screen.queryByText(FEEDBACK_LABELS.progressBarFailed)).not.toBeInTheDocument(),
    );
  });

  it('saves a position chosen with the keyboard and also when the selected one is chosen again', async () => {
    await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });
    await renderApp('/configuracoes');

    const bottom = positionRadio('bottom');
    await waitFor(() => expect(bottom).toBeEnabled());
    expect(bottom).toBeChecked();

    bottom.focus();
    fireEvent.keyDown(bottom, { key: 'ArrowLeft' });
    const right = positionRadio('right');
    await waitFor(async () => expect((await appSettingsRepo.get())?.progressBar).toBe('right'));
    await waitFor(() => expect(right).toBeChecked());
    expect(right).toHaveFocus();

    fireEvent.keyDown(right, { key: 'Home' });
    const left = positionRadio('left');
    await waitFor(async () => expect((await appSettingsRepo.get())?.progressBar).toBe('left'));
    await waitFor(() => expect(left).toBeChecked());
    expect(left).toHaveFocus();

    fireEvent.keyDown(left, { key: 'End' });
    const hidden = positionRadio('hidden');
    await waitFor(async () => expect((await appSettingsRepo.get())?.progressBar).toBe('hidden'));
    await waitFor(() => expect(hidden).toBeChecked());
    expect(hidden).toHaveFocus();

    const updateSpy = vi.spyOn(appSettingsRepo, 'update');
    fireEvent.click(hidden);
    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith({ progressBar: 'hidden' }));
    expect(hidden).toBeChecked();
  });

  it('keeps toggling a switch when its row text is clicked', async () => {
    await renderApp('/configuracoes');

    const organizeSwitch = screen.getByRole('switch', {
      name: SETTINGS_LABELS.organizeByFileName,
    });
    await waitFor(() => expect(organizeSwitch).toBeEnabled());
    expect(organizeSwitch).toBeChecked();

    fireEvent.click(screen.getByText(SETTINGS_LABELS.organizeByFileNameHint));
    await waitFor(() => expect(organizeSwitch).not.toBeChecked());
    await waitFor(async () =>
      expect((await appSettingsRepo.get())?.organizeByFileName).toBe(false),
    );

    fireEvent.click(screen.getByText(SETTINGS_LABELS.organizeByFileName));
    await waitFor(() => expect(organizeSwitch).toBeChecked());
    await waitFor(async () => expect((await appSettingsRepo.get())?.organizeByFileName).toBe(true));
  });

  it('saves the metadata language and keeps it after a reload', async () => {
    await renderApp('/configuracoes');
    expect(await appSettingsRepo.get()).toBeUndefined();

    const select = screen.getByRole('combobox', { name: SETTINGS_LABELS.language });
    await waitFor(() => expect(select).toBeEnabled());
    expect(select).toHaveValue('pt-BR');

    fireEvent.change(select, { target: { value: 'en' } });
    await waitFor(async () => expect((await appSettingsRepo.get())?.metadataLanguage).toBe('en'));
    await waitFor(() => expect(select).toHaveValue('en'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    cleanup();
    resetAppSettingsCacheForTests();
    await renderApp('/configuracoes');
    const reloaded = screen.getByRole('combobox', { name: SETTINGS_LABELS.language });
    await waitFor(() => expect(reloaded).toBeEnabled());
    expect(reloaded).toHaveValue('en');
  });

  it('keeps the saved language, shows a retryable error toast and saves on retry', async () => {
    expect(SETTINGS_TOAST_KEYS.metadataLanguage).toBe('settings:metadata-language');
    await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });
    await renderApp('/configuracoes');

    const select = screen.getByRole('combobox', { name: SETTINGS_LABELS.language });
    await waitFor(() => expect(select).toBeEnabled());
    expect(select).toHaveValue('pt-BR');

    const spy = vi
      .spyOn(appSettingsRepo, 'update')
      .mockRejectedValueOnce(new Error('language fail'));
    fireEvent.change(select, { target: { value: 'en' } });

    expect(await screen.findByText(FEEDBACK_LABELS.metadataLanguageFailed)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(select).toHaveValue('pt-BR');
    expect((await appSettingsRepo.get())?.metadataLanguage).toBe('pt-BR');

    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.metadataLanguage).toBe('en'));
    await waitFor(() => expect(select).toHaveValue('en'));
    await waitFor(() =>
      expect(screen.queryByText(FEEDBACK_LABELS.metadataLanguageFailed)).not.toBeInTheDocument(),
    );
  });

  it('choosing OLED updates data-theme, Dexie and the localStorage mirror', async () => {
    await renderApp('/configuracoes');
    fireEvent.click(screen.getByRole('radio', { name: SETTINGS_THEME_LABELS.oled }));
    expect(document.documentElement.dataset.theme).toBe('oled');
    expect(screen.getByRole('radio', { name: SETTINGS_THEME_LABELS.oled })).toBeChecked();

    await waitFor(() => expect(window.localStorage.getItem('estante:theme')).toBe('oled'));
    expect((await appSettingsRepo.get())?.theme).toBe('oled');
  });

  it('toggling the sidebar persists and swaps the top bar for the sidebar', async () => {
    await renderApp('/configuracoes');
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: SIDEBAR_SWITCH }));

    await waitFor(() => expect(screen.getByRole('switch', { name: SIDEBAR_SWITCH })).toBeChecked());
    expect((await appSettingsRepo.get())?.sidebar).toBe(true);
    // The layout has its own live query: it may re-render a tick after the switch does.
    expect(await screen.findByRole('navigation', { name: 'Barra lateral' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('switch', { name: SIDEBAR_SWITCH }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.sidebar).toBe(false));
    expect(await screen.findByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('navigation', { name: 'Barra lateral' })).not.toBeInTheDocument(),
    );
  });

  it('saves "Continuar lendo"', async () => {
    await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });
    await renderApp('/configuracoes');

    const continueSwitch = screen.getByRole('switch', { name: CONTINUE_SWITCH });
    await waitFor(() => expect(continueSwitch).toBeEnabled());
    expect(continueSwitch).toBeChecked();

    fireEvent.click(continueSwitch);
    await waitFor(async () =>
      expect((await appSettingsRepo.get())?.showContinueReading).toBe(false),
    );
    await waitFor(() => expect(continueSwitch).not.toBeChecked());
  });

  it('saves the library settings even before the settings row exists', async () => {
    await renderApp('/configuracoes');
    expect(await appSettingsRepo.get()).toBeUndefined();

    const continueSwitch = screen.getByRole('switch', { name: CONTINUE_SWITCH });
    await waitFor(() => expect(continueSwitch).toBeEnabled());

    fireEvent.click(continueSwitch);
    await waitFor(async () =>
      expect((await appSettingsRepo.get())?.showContinueReading).toBe(false),
    );
  });

  it('saves "Organizar pelo nome do arquivo", on by default, and keeps it after a reload', async () => {
    await renderApp('/configuracoes');
    expect(await appSettingsRepo.get()).toBeUndefined();

    const organizeSwitch = screen.getByRole('switch', { name: ORGANIZE_SWITCH });
    await waitFor(() => expect(organizeSwitch).toBeEnabled());
    expect(organizeSwitch).toBeChecked();

    fireEvent.click(organizeSwitch);
    await waitFor(async () =>
      expect((await appSettingsRepo.get())?.organizeByFileName).toBe(false),
    );
    await waitFor(() => expect(organizeSwitch).not.toBeChecked());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    cleanup();
    resetAppSettingsCacheForTests();
    await renderApp('/configuracoes');
    const reloaded = screen.getByRole('switch', { name: ORGANIZE_SWITCH });
    await waitFor(() => expect(reloaded).toBeEnabled());
    expect(reloaded).not.toBeChecked();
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
    const continueSwitch = screen.getByRole('switch', { name: CONTINUE_SWITCH });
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

    // 2. "Organizar pelo nome do arquivo" rejects, stays on, and retry works after navigating away.
    const organizeSwitch = screen.getByRole('switch', { name: ORGANIZE_SWITCH });
    spy = vi.spyOn(appSettingsRepo, 'update').mockRejectedValueOnce(new Error('organize fail'));
    fireEvent.click(organizeSwitch);
    expect(await screen.findByText(FEEDBACK_LABELS.organizeByFileNameFailed)).toBeInTheDocument();
    expect(organizeSwitch).toBeChecked();

    spy.mockRestore();
    await act(async () => {
      await router.navigate('/');
    });
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () =>
      expect((await appSettingsRepo.get())?.organizeByFileName).toBe(false),
    );
    await waitFor(() =>
      expect(screen.queryByText(FEEDBACK_LABELS.organizeByFileNameFailed)).not.toBeInTheDocument(),
    );

    // 3. Navigate back: sidebar and theme failures revert and retry cleanly.
    await act(async () => {
      await router.navigate('/configuracoes');
    });
    const sidebarSwitch = await screen.findByRole('switch', { name: SIDEBAR_SWITCH });
    spy = vi.spyOn(appSettingsRepo, 'update').mockRejectedValueOnce(new Error('sidebar fail'));
    fireEvent.click(sidebarSwitch);
    expect(await screen.findByText(FEEDBACK_LABELS.sidebarFailed)).toBeInTheDocument();
    expect(sidebarSwitch).not.toBeChecked();

    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.sidebar).toBe(true));
    expect(await screen.findByRole('switch', { name: SIDEBAR_SWITCH })).toBeChecked();

    spy = vi.spyOn(appSettingsRepo, 'update').mockRejectedValueOnce(new Error('theme fail'));
    fireEvent.click(screen.getByRole('radio', { name: SETTINGS_THEME_LABELS.oled }));
    expect(await screen.findByText(FEEDBACK_LABELS.themeFailed)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: SETTINGS_THEME_LABELS.matte })).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe('matte');

    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(async () => expect((await appSettingsRepo.get())?.theme).toBe('oled'));
    expect(document.documentElement.dataset.theme).toBe('oled');
    expect(screen.getByRole('radio', { name: SETTINGS_THEME_LABELS.oled })).toBeChecked();
  });

  it('scrolls to Armazenamento and focuses its title when opened with a hash', async () => {
    mockMotion(true);
    const scrollIntoView = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      await renderApp('/configuracoes#armazenamento');

      const title = screen.getByRole('heading', {
        level: 2,
        name: SETTINGS_SECTION_LABELS.storage,
      });
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
      expect(title).toHaveFocus();
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it('scrolls and focuses Armazenamento when reached by navigation inside the app', async () => {
    mockMotion(true);
    const scrollIntoView = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      const router = await renderApp('/configuracoes');
      expect(scrollIntoView).not.toHaveBeenCalled();

      await act(async () => {
        await router.navigate('/configuracoes#armazenamento');
      });

      const title = screen.getByRole('heading', {
        level: 2,
        name: SETTINGS_SECTION_LABELS.storage,
      });
      await waitFor(() =>
        expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' }),
      );
      expect(title).toHaveFocus();
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it('does not smooth-scroll to Armazenamento with reduced motion', async () => {
    mockMotion(false);
    const scrollIntoView = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      await renderApp('/configuracoes#armazenamento');

      const title = screen.getByRole('heading', {
        level: 2,
        name: SETTINGS_SECTION_LABELS.storage,
      });
      await waitFor(() =>
        expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' }),
      );
      expect(title).toHaveFocus();
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });
});

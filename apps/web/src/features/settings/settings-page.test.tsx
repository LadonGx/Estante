import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockViewport, renderApp } from '../../app/test-utils';

beforeEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  mockViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SettingsPage', () => {
  it('shows the three themes with the current one checked', () => {
    renderApp('/configuracoes');
    expect(screen.getByRole('heading', { level: 1, name: 'Configurações' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Dark Matte' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'OLED' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Claro' })).not.toBeChecked();
  });

  it('choosing OLED updates data-theme and storage', () => {
    renderApp('/configuracoes');
    fireEvent.click(screen.getByRole('radio', { name: 'OLED' }));
    expect(document.documentElement.dataset.theme).toBe('oled');
    expect(window.localStorage.getItem('estante:theme')).toBe('oled');
    expect(screen.getByRole('radio', { name: 'OLED' })).toBeChecked();
  });

  it('toggling the sidebar persists and swaps the top bar for the sidebar', () => {
    renderApp('/configuracoes');
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: /Mostrar barra lateral/ }));

    expect(window.localStorage.getItem('estante:sidebar')).toBe('true');
    expect(screen.getByRole('switch', { name: /Mostrar barra lateral/ })).toBeChecked();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Barra lateral' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: /Mostrar barra lateral/ }));
    expect(window.localStorage.getItem('estante:sidebar')).toBe('false');
  });
});

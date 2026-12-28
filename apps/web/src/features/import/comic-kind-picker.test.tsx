import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { initAppSettings } from '../../data/app-settings-init';
import { resetDbForTests } from '../../data/db';
import { appSettingsRepo } from '../../data/repos';
import { ToastProvider } from '../../ui';
import { ComicKindPicker, type ComicKind } from './comic-kind-picker';

const onChange = vi.fn<(kind: ComicKind) => void>();

function Owner(): ReactElement {
  const [value, setValue] = useState<ComicKind>('comic');
  return (
    <ComicKindPicker
      value={value}
      onChange={(kind) => {
        setValue(kind);
        onChange(kind);
      }}
    />
  );
}

function renderPicker(): void {
  render(
    <ToastProvider>
      <Owner />
    </ToastProvider>,
  );
}

const savedKind = async () => (await appSettingsRepo.get())?.defaultComicKind;

beforeEach(async () => {
  window.localStorage.clear();
  await resetDbForTests();
  await initAppSettings();
  onChange.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ComicKindPicker', () => {
  it('is a named radio group that saves the chosen kind in the settings', async () => {
    renderPicker();
    expect(
      screen.getByRole('radiogroup', { name: 'Quadrinhos sem tipo definido entram como' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Mangá' }));

    expect(onChange).toHaveBeenCalledExactlyOnceWith('manga');
    expect(screen.getByRole('radio', { name: 'Mangá' })).toBeChecked();
    await waitFor(async () => expect(await savedKind()).toBe('manga'));
  });

  it('tells about a failed save, keeps the choice and saves it on retry', async () => {
    const update = vi
      .spyOn(appSettingsRepo, 'update')
      .mockRejectedValueOnce(new Error('tx failed'));
    renderPicker();

    fireEvent.click(screen.getByRole('radio', { name: 'Mangá' }));

    expect(await screen.findByText(FEEDBACK_LABELS.comicKindFailed)).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledExactlyOnceWith('manga');
    expect(screen.getByRole('radio', { name: 'Mangá' })).toBeChecked();
    expect(await savedKind()).toBe('comic');

    update.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(async () => expect(await savedKind()).toBe('manga'));
    await waitFor(() =>
      expect(screen.queryByText(FEEDBACK_LABELS.comicKindFailed)).not.toBeInTheDocument(),
    );
  });

  it('does not report the failure of a save that a newer choice replaced', async () => {
    let fail: (error: Error) => void = () => undefined;
    const update = vi.spyOn(appSettingsRepo, 'update').mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    renderPicker();

    fireEvent.click(screen.getByRole('radio', { name: 'Mangá' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('radio', { name: 'HQ' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    fail(new Error('tx failed'));
    await waitFor(async () => expect(await savedKind()).toBe('comic'));

    expect(screen.queryByText(FEEDBACK_LABELS.comicKindFailed)).not.toBeInTheDocument();
  });
});

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import { FEEDBACK_LABELS, READER_OPTIONS_LABELS } from '../../../constants/labels';
import { db, resetDbForTests } from '../../../data/db';
import { readerSettingsRepo, workRepo, type ReaderSettingsValues } from '../../../data/repos';
import { workInput } from '../../../data/repos/test-fixtures';
import { ToastProvider, useToast, type ToastContextValue } from '../../../ui';
import {
  restoreReaderSettings,
  saveReaderSettings,
  subscribeReaderSettings,
  type ReaderSettingsPatch,
  type ReaderSettingsSection,
} from './save-reader-settings';

let toast: ToastContextValue;
function ToastProbe(): null {
  const context = useToast();
  useEffect(() => {
    toast = context;
  }, [context]);
  return null;
}

let workId: string;

beforeEach(async () => {
  await resetDbForTests();
  workId = (await workRepo.create(workInput({ kind: 'manga' }))).id;
  // Only the toasts are on screen: restore and undo need no panel.
  render(
    <ToastProvider>
      <ToastProbe />
    </ToastProvider>,
  );
});

function values(
  visual: Partial<ReaderSettingsValues['visual']> = {},
  text: Partial<ReaderSettingsValues['text']> = {},
): ReaderSettingsValues {
  return {
    visual: { ...DEFAULT_READER_SETTINGS.visual, ...visual },
    text: { ...DEFAULT_READER_SETTINGS.text, ...text },
  };
}

/** Everything changed, including what only spec 18 shows. */
const CUSTOM = values(
  { mode: 'double', fit: 'original', brightness: 60, grayscale: true, direction: 'rtl' },
  { theme: 'sepia', fontSize: 140 },
);

const stored = () => readerSettingsRepo.getForWork(workId);

async function save(change: Parameters<typeof saveReaderSettings>[1]): Promise<boolean> {
  return act(() => saveReaderSettings(workId, change, toast));
}

async function restore(...sections: ReaderSettingsSection[]): Promise<boolean> {
  return act(() => restoreReaderSettings(workId, sections, toast));
}

function failNextWrite(error: Error = new Error('disk')): void {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(readerSettingsRepo, 'updateFields').mockRejectedValueOnce(error);
}

/** Lets the reads of the change work and fails only the write. */
function failNextPut(): void {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(db.readerSettings, 'put').mockRejectedValueOnce(new Error('disk') as never);
}

const retryButton = () => screen.queryByRole('button', { name: FEEDBACK_LABELS.retry });
const undoButton = () => screen.queryByRole('button', { name: FEEDBACK_LABELS.undo });
const failures = () => screen.queryAllByText(FEEDBACK_LABELS.readerSettingsFailed);

async function clickAndWait(element: HTMLElement | null, expected: ReaderSettingsValues) {
  fireEvent.click(element!);
  await waitFor(async () => expect(await stored()).toEqual(expected));
  await act(async () => {});
}

describe('saveReaderSettings', () => {
  it('writes in the order asked, and tells the subscribers what is stored', async () => {
    const seen: string[] = [];
    const unsubscribe = subscribeReaderSettings(workId, (now) => seen.push(now.visual.mode));

    await act(() =>
      Promise.all([
        saveReaderSettings(workId, { visual: { mode: 'longStrip' } }, toast),
        saveReaderSettings(
          workId,
          (current) => ({
            visual: { mode: current.visual.mode === 'longStrip' ? 'single' : 'longStrip' },
          }),
          toast,
        ),
      ]),
    );
    unsubscribe();

    expect(seen).toEqual(['longStrip', 'single']);
    expect((await stored()).visual.mode).toBe('single');
  });

  it('retries only the fields that failed, and keeps the failure while another field saves', async () => {
    failNextWrite();
    expect(await save({ visual: { fit: 'width' } })).toBe(false);
    expect(await save({ visual: { mode: 'longStrip' } })).toBe(true);
    expect(failures()).toHaveLength(1);

    // Written by another tab meanwhile: the retry must not bring back what it never failed to write.
    await readerSettingsRepo.save(workId, values({ mode: 'single', background: 'white' }));
    const update = vi.spyOn(readerSettingsRepo, 'updateFields').mockClear();
    await clickAndWait(retryButton(), values({ background: 'white', fit: 'width' }));

    expect(update).toHaveBeenCalledTimes(1);
    expect(retryButton()).not.toBeInTheDocument();
  });

  it('has one toast for the work with every field still failed', async () => {
    failNextWrite();
    await save({ visual: { fit: 'width' } });
    failNextWrite();
    await save({ visual: { background: 'oled' } });

    expect(failures()).toHaveLength(1);
    await clickAndWait(retryButton(), values({ fit: 'width', background: 'oled' }));
  });

  it('lets a newer choice of the same field replace the failed one', async () => {
    failNextWrite();
    await save({ visual: { fit: 'width' } });
    await save({ visual: { fit: 'screen' } });

    // Nothing left to retry, so the toast is gone.
    expect(failures()).toHaveLength(0);
  });

  it('retries the newer value when the newer choice fails too', async () => {
    failNextWrite();
    await save({ visual: { background: 'oled' } });
    failNextWrite();
    await save({ visual: { background: 'white' } });

    await clickAndWait(retryButton(), values({ background: 'white' }));
  });

  it('writes the value the mode button meant when only the write failed', async () => {
    failNextPut();
    await save((current) => ({
      visual: { mode: current.visual.mode === 'single' ? 'longStrip' : 'single' },
    }));

    await clickAndWait(retryButton(), values({ mode: 'longStrip' }));
  });

  it('runs the change again on retry when the stored values could not be read', async () => {
    failNextWrite();
    await save(() => ({ visual: { mode: 'longStrip' } }));

    await clickAndWait(retryButton(), values({ mode: 'longStrip' }));
  });

  it('keeps a change it could not read while another field saves', async () => {
    failNextWrite();
    await save(() => ({ visual: { mode: 'longStrip' } }));
    await save({ visual: { fit: 'width' } });
    expect(failures()).toHaveLength(1);

    await clickAndWait(retryButton(), values({ mode: 'longStrip', fit: 'width' }));
  });

  it('drops a change it could not read once the same field is chosen again', async () => {
    failNextWrite();
    await save(() => ({ visual: { mode: 'longStrip' } }));
    await save({ visual: { mode: 'single' } });

    expect(failures()).toHaveLength(0);
    expect((await stored()).visual.mode).toBe('single');
  });

  it('forgets the failed fields when the person closes the toast', async () => {
    failNextWrite();
    await save({ visual: { fit: 'width' } });
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.closeToast }));
    failNextWrite();
    await save({ visual: { background: 'oled' } });

    await clickAndWait(retryButton(), values({ background: 'oled' }));
  });

  it('says when there is no space', async () => {
    failNextWrite(new DOMException('full', 'QuotaExceededError'));
    await save({ visual: { fit: 'width' } });

    expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();
  });
});

describe('restoreReaderSettings and "Desfazer"', () => {
  beforeEach(async () => {
    await readerSettingsRepo.save(workId, CUSTOM);
  });

  it('writes every default of the sections shown and offers to take it back', async () => {
    expect(await restore('visual')).toBe(true);

    expect(await stored()).toEqual({ visual: values().visual, text: CUSTOM.text });
    expect(screen.getByText(READER_OPTIONS_LABELS.restored)).toBeInTheDocument();
    expect(undoButton()).toBeInTheDocument();
  });

  it('gives back exactly what was stored, with `progressBar: null` and the values of spec 18', async () => {
    await restore('visual', 'text');
    await clickAndWait(undoButton(), CUSTOM);

    expect((await stored()).visual.progressBar).toBeNull();
    expect(undoButton()).not.toBeInTheDocument();
  });

  it('gives back a chosen position of the bar', async () => {
    await readerSettingsRepo.save(workId, values({ progressBar: 'top' }));
    await restore('visual');
    expect((await stored()).visual.progressBar).toBeNull();

    await clickAndWait(undoButton(), values({ progressBar: 'top' }));
  });

  it('touches only the sections restored', async () => {
    await restore('visual');
    const text = { ...CUSTOM.text, theme: 'oled' } as const;
    // Changed in another tab: not part of the restore, so not part of the undo.
    await readerSettingsRepo.save(workId, { visual: values().visual, text });

    await clickAndWait(undoButton(), { visual: CUSTOM.visual, text });
  });

  it.each<[string, ReaderSettingsPatch]>([
    ['a field of the same section', { visual: { background: 'oled' } }],
    ['a field of another section', { text: { font: 'sans' } }],
  ])('closes on a later change of %s, before it is written', async (_name, change) => {
    await restore('visual');
    const dismiss = vi.spyOn(toast, 'dismiss').mockClear();
    const put = vi.spyOn(db.readerSettings, 'put').mockClear();

    await save(change);

    const closed = dismiss.mock.calls.findIndex(
      ([key]) => key === `reader-settings-undo:${workId}`,
    );
    expect(dismiss.mock.invocationCallOrder[closed]).toBeLessThan(put.mock.invocationCallOrder[0]!);
    expect(undoButton()).not.toBeInTheDocument();
  });

  it('stays open when the value chosen is the one already there', async () => {
    await restore('visual');
    await save({ visual: { mode: 'single' } });

    expect(undoButton()).toBeInTheDocument();
  });

  it('stays open on a change of another work', async () => {
    const other = (await workRepo.create(workInput())).id;
    await restore('visual');
    await act(() => saveReaderSettings(other, { visual: { mode: 'longStrip' } }, toast));

    expect(undoButton()).toBeInTheDocument();
  });

  it('gives back only the fields another tab has not changed', async () => {
    await restore('visual');
    await readerSettingsRepo.save(workId, {
      visual: values({ direction: 'ltr', background: 'white' }).visual,
      text: CUSTOM.text,
    });

    await clickAndWait(undoButton(), {
      visual: { ...CUSTOM.visual, direction: 'ltr', background: 'white' },
      text: CUSTOM.text,
    });
  });

  it('gives back one "Desfazer" for two restores, with what another tab chose in between', async () => {
    await restore('visual');
    await readerSettingsRepo.save(workId, {
      visual: values({ background: 'white' }).visual,
      text: CUSTOM.text,
    });
    await restore('visual');
    expect(screen.getAllByRole('button', { name: FEEDBACK_LABELS.undo })).toHaveLength(1);

    await clickAndWait(undoButton(), {
      visual: { ...CUSTOM.visual, background: 'white' },
      text: CUSTOM.text,
    });
  });

  it('gives back both sections when a later restore covers one more', async () => {
    await restore('visual');
    await restore('visual', 'text');
    expect(screen.getAllByRole('button', { name: FEEDBACK_LABELS.undo })).toHaveLength(1);

    await clickAndWait(undoButton(), CUSTOM);
  });

  it('gives back both sections when both restores are asked in the same tick', async () => {
    await act(() =>
      Promise.all([
        restoreReaderSettings(workId, ['visual'], toast),
        restoreReaderSettings(workId, ['visual', 'text'], toast),
      ]),
    );

    await clickAndWait(undoButton(), CUSTOM);
  });

  it('counts only the second restore for what a choice in between closed', async () => {
    await restore('visual');
    await save({ visual: { background: 'white' } });
    await restore('visual', 'text');

    await clickAndWait(undoButton(), {
      visual: values({ background: 'white' }).visual,
      text: CUSTOM.text,
    });
  });

  it('leaves alone what another tab chose outside the second restore', async () => {
    await restore('visual');
    await readerSettingsRepo.save(workId, {
      visual: values({ mode: 'longStrip' }).visual,
      text: CUSTOM.text,
    });
    await restore('text');

    await clickAndWait(undoButton(), {
      visual: { ...CUSTOM.visual, mode: 'longStrip' },
      text: CUSTOM.text,
    });
  });

  it('offers the first "Desfazer" again when the second restore fails to write', async () => {
    await restore('visual');
    failNextPut();
    expect(await restore('visual', 'text')).toBe(false);
    expect(failures()).toHaveLength(1);

    await clickAndWait(undoButton(), CUSTOM);
  });

  it('gives back both sections when the failed second restore is retried', async () => {
    await restore('visual');
    failNextPut();
    await restore('visual', 'text');

    await clickAndWait(retryButton(), values());
    await clickAndWait(undoButton(), CUSTOM);
  });

  it('carries a failed undo into a later restore that changes something', async () => {
    await restore('visual');
    failNextWrite();
    fireEvent.click(undoButton()!);
    await screen.findByText(FEEDBACK_LABELS.undoFailed);

    await restore('visual', 'text');

    expect(screen.queryByText(FEEDBACK_LABELS.undoFailed)).not.toBeInTheDocument();
    await clickAndWait(undoButton(), CUSTOM);
  });

  it('offers the failed undo again when the next restore fails to write', async () => {
    await restore('visual');
    failNextWrite();
    fireEvent.click(undoButton()!);
    await screen.findByText(FEEDBACK_LABELS.undoFailed);

    failNextPut();
    await restore('visual', 'text');

    expect(screen.getByText(FEEDBACK_LABELS.undoFailed)).toBeInTheDocument();
    // The restore's own failure has a retry too: the undo's is the one in its toast.
    const undoToast = screen.getByText(FEEDBACK_LABELS.undoFailed).closest('[data-tone]');
    await clickAndWait(
      within(undoToast as HTMLElement).getByRole('button', { name: FEEDBACK_LABELS.retry }),
      CUSTOM,
    );
  });

  it('still closes on a choice that fails to write', async () => {
    await restore('visual');
    failNextPut();
    await save({ visual: { background: 'oled' } });

    expect(undoButton()).not.toBeInTheDocument();
  });

  it('keeps what "Desfazer" gives back when restoring is hit twice in the same tick', async () => {
    await act(() =>
      Promise.all([
        restoreReaderSettings(workId, ['visual', 'text'], toast),
        restoreReaderSettings(workId, ['visual', 'text'], toast),
      ]),
    );
    expect(screen.getAllByRole('button', { name: FEEDBACK_LABELS.undo })).toHaveLength(1);

    await clickAndWait(undoButton(), CUSTOM);
    expect((await stored()).visual.progressBar).toBeNull();
  });

  it('keeps it through later restores that change nothing, while the toast is open', async () => {
    await restore('visual', 'text');
    await restore('visual', 'text');
    await restore('visual');

    await clickAndWait(undoButton(), CUSTOM);
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      'the person closed it',
      async () => fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.closeToast })),
    ],
    [
      'it was used',
      async () => {
        await clickAndWait(undoButton(), CUSTOM);
        // Another tab goes back to the defaults, so the next restore changes nothing.
        await readerSettingsRepo.save(workId, values());
      },
    ],
    [
      'a later choice closed it',
      async () => {
        await save({ visual: { background: 'oled' } });
        await save({ visual: { background: 'default' } });
      },
    ],
  ])('never offers "Desfazer" again after %s', async (_name, leave) => {
    await restore('visual', 'text');
    await leave();
    await restore('visual', 'text');

    expect(screen.getByText(READER_OPTIONS_LABELS.restored)).toBeInTheDocument();
    expect(undoButton()).not.toBeInTheDocument();
  });

  it('never offers "Desfazer" again after it timed out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await restore('visual');
      act(() => void vi.advanceTimersByTime(8000));
      expect(undoButton()).not.toBeInTheDocument();
      await restore('visual');

      expect(screen.getByText(READER_OPTIONS_LABELS.restored)).toBeInTheDocument();
      expect(undoButton()).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives back the later choice when a restore changes it again', async () => {
    await restore('visual');
    await save({ visual: { background: 'white' } });
    await restore('visual');

    await clickAndWait(undoButton(), {
      visual: values({ background: 'white' }).visual,
      text: CUSTOM.text,
    });
  });

  it('keeps a failed undo and its retry through a restore that changes nothing', async () => {
    await restore('visual', 'text');
    failNextWrite();
    fireEvent.click(undoButton()!);
    await screen.findByText(FEEDBACK_LABELS.undoFailed);

    await restore('visual', 'text');

    expect(screen.getByText(FEEDBACK_LABELS.undoFailed)).toBeInTheDocument();
    await clickAndWait(retryButton(), CUSTOM);
  });

  it('writes nothing, and reports no error, when "Desfazer" comes after the work was deleted', async () => {
    await restore('visual', 'text');
    await workRepo.softDeleteWork(workId);
    const rows = await db.readerSettings.toArray();
    const logged = vi.spyOn(console, 'error');
    const update = vi.spyOn(readerSettingsRepo, 'updateFields');

    fireEvent.click(undoButton()!);
    await act(() => update.mock.results[0]!.value as Promise<unknown>);
    await act(async () => {});

    expect(await db.readerSettings.toArray()).toEqual(rows);
    expect(screen.queryByText(FEEDBACK_LABELS.undoFailed)).not.toBeInTheDocument();
    expect(failures()).toHaveLength(0);
    expect(logged).not.toHaveBeenCalled();
  });

  it('tells a failed undo and tries it again', async () => {
    await restore('visual', 'text');
    failNextWrite();
    fireEvent.click(undoButton()!);
    await screen.findByText(FEEDBACK_LABELS.undoFailed);
    expect(await stored()).toEqual(values());

    await clickAndWait(retryButton(), CUSTOM);
    expect(screen.queryByText(FEEDBACK_LABELS.undoFailed)).not.toBeInTheDocument();
  });

  it('closes a failed undo on a later change, which it must not overwrite', async () => {
    await restore('visual');
    failNextWrite();
    fireEvent.click(undoButton()!);
    await screen.findByText(FEEDBACK_LABELS.undoFailed);

    await save({ visual: { background: 'oled' } });

    expect(screen.queryByText(FEEDBACK_LABELS.undoFailed)).not.toBeInTheDocument();
  });

  it('retries a failed restore and then offers the undo', async () => {
    failNextWrite();
    expect(await restore('visual')).toBe(false);
    expect(undoButton()).not.toBeInTheDocument();
    expect(await stored()).toEqual(CUSTOM);

    await clickAndWait(retryButton(), { visual: values().visual, text: CUSTOM.text });
    await clickAndWait(undoButton(), CUSTOM);
  });

  it('a restore replaces the failures of the fields it writes', async () => {
    failNextWrite();
    await save({ visual: { background: 'white' } });
    await restore('visual');

    expect(failures()).toHaveLength(0);
  });
});

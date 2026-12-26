import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { progressRepo, workFileRepo } from '../../data/repos';
import { ToastProvider, useToast, type ToastContextValue } from '../../ui';
import { noteProgress, openProgress, saveProgress, type ProgressWrite } from './progress-saver';

type StoredFile = Awaited<ReturnType<typeof workFileRepo.get>>;
type StoredRow = Awaited<ReturnType<typeof progressRepo.getByWorkFileId>>;

let toast: ToastContextValue;

function Capture({ onToast }: { onToast(value: ToastContextValue): void }): null {
  const value = useToast();
  useEffect(() => onToast(value), [onToast, value]);
  return null;
}

// The saver keeps its state per file for the whole session: every test takes its own file.
let counter = 0;
let fileId: string;

beforeEach(() => {
  counter += 1;
  fileId = `file-${counter}`;
  vi.spyOn(progressRepo, 'getByWorkFileId').mockResolvedValue(undefined);
  vi.spyOn(workFileRepo, 'get').mockResolvedValue({ id: fileId } as StoredFile);
  render(
    <ToastProvider>
      <Capture
        onToast={(value) => {
          toast = value;
        }}
      />
    </ToastProvider>,
  );
  openProgress(fileId);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const failing = () => vi.fn<ProgressWrite>(async () => Promise.reject(new Error('disk')));
const working = () => vi.fn<ProgressWrite>(async () => undefined);

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { write: () => promise, resolve, reject };
}

async function save(write: ProgressWrite, onFailure?: () => void): Promise<void> {
  await act(async () => saveProgress(fileId, write, toast, onFailure));
}

/** Lets the clock move past the current millisecond. */
const tick = async (): Promise<void> => {
  const start = Date.now();
  await vi.waitUntil(() => Date.now() > start, { interval: 1 });
};

const toasts = () => screen.queryAllByText(FEEDBACK_LABELS.progressFailed);
const retryButton = () => screen.getByRole('button', { name: FEEDBACK_LABELS.retry });
const click = async (element: HTMLElement): Promise<void> => {
  await act(async () => {
    fireEvent.click(element);
  });
};

describe('saveProgress', () => {
  it('shows one toast per file, not one per page, and tells each failed write', async () => {
    const onFailure = vi.fn();

    await save(failing(), onFailure);
    await save(failing(), onFailure);
    await save(failing(), onFailure);

    expect(toasts()).toHaveLength(1);
    expect(onFailure).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(FEEDBACK_LABELS.noSpace)).not.toBeInTheDocument();
  });

  it('says there is no space for a quota error', async () => {
    await save(async () => Promise.reject(new DOMException('full', 'QuotaExceededError')));

    expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();
  });

  it('closes the toast when the next page turn saves', async () => {
    await save(failing());

    await save(working());

    expect(toasts()).toHaveLength(0);
  });

  it('retries with the latest position, then closes', async () => {
    const first = failing();
    await save(first);
    const latest = working();
    noteProgress(fileId, latest);

    await click(retryButton());

    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
    expect(toasts()).toHaveLength(0);
  });

  it('brings the toast back when the retry fails too', async () => {
    const write = failing();
    await save(write);

    await click(retryButton());

    expect(write).toHaveBeenCalledTimes(2);
    expect(toasts()).toHaveLength(1);
  });

  it('stays closed by hand until the file is opened again', async () => {
    await save(failing());
    await click(screen.getByRole('button', { name: FEEDBACK_LABELS.closeToast }));

    await save(failing());
    expect(toasts()).toHaveLength(0);

    openProgress(fileId);
    await save(failing());
    expect(toasts()).toHaveLength(1);
  });

  it('ignores an old failure that arrives after a newer success', async () => {
    const old = deferred();
    const onFailure = vi.fn();
    await save(old.write, onFailure);
    await save(working());

    await act(async () => old.reject(new Error('late')));

    expect(toasts()).toHaveLength(0);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('keeps the toast when an old success arrives after a newer failure', async () => {
    const old = deferred();
    await save(old.write);
    await save(failing());

    await act(async () => old.resolve());

    expect(toasts()).toHaveLength(1);
  });

  it('does not write over a position saved by someone else after the failure', async () => {
    const write = failing();
    await save(write);
    vi.mocked(progressRepo.getByWorkFileId).mockResolvedValue({
      updatedAt: '9999-01-01T00:00:00.000Z',
    } as StoredRow);

    await click(retryButton());

    expect(write).toHaveBeenCalledTimes(1);
  });

  it('does not write over a position saved by someone else while the write was failing', async () => {
    const slow = deferred();
    const write = vi.fn<ProgressWrite>(slow.write);
    await save(write);
    await tick();
    const updatedAt = new Date().toISOString();
    await tick();
    await act(async () => slow.reject(new Error('disk')));
    vi.mocked(progressRepo.getByWorkFileId).mockResolvedValue({ updatedAt } as StoredRow);

    await click(retryButton());

    expect(write).toHaveBeenCalledTimes(1);
  });

  it('still retries when the newer row came from an older write of this reader', async () => {
    const old = deferred();
    await save(old.write);
    const latest = vi.fn<ProgressWrite>().mockRejectedValueOnce(new Error('disk'));
    latest.mockResolvedValue(undefined);
    await save(latest);
    await tick();
    const updatedAt = new Date().toISOString();
    await act(async () => old.resolve());
    vi.mocked(progressRepo.getByWorkFileId).mockResolvedValue({ updatedAt } as StoredRow);

    await click(retryButton());

    expect(latest).toHaveBeenCalledTimes(2);
    expect(toasts()).toHaveLength(0);
  });

  it('gives up on a retry when the file was deleted meanwhile', async () => {
    const write = failing();
    await save(write);
    vi.mocked(workFileRepo.get).mockResolvedValue(undefined);

    await click(retryButton());

    expect(write).toHaveBeenCalledTimes(1);
    expect(toasts()).toHaveLength(0);
  });
});

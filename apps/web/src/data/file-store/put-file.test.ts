import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { putFileInWorker, type PutFileResponse } from './put-file';

class FakeWorker {
  static created: FakeWorker[] = [];
  static postFails = false;

  onmessage: ((event: { data: PutFileResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly terminate = vi.fn();
  readonly postMessage = vi.fn(() => {
    if (FakeWorker.postFails) throw new Error('cannot clone');
  });

  constructor(
    readonly url: URL,
    readonly options: WorkerOptions,
  ) {
    FakeWorker.created.push(this);
  }
}

beforeEach(() => {
  FakeWorker.created = [];
  FakeWorker.postFails = false;
  vi.stubGlobal('Worker', FakeWorker);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const data = new Blob(['cover']);

function start(): { writing: Promise<void>; worker: FakeWorker } {
  const writing = putFileInWorker('covers/work-1', data);
  return { writing, worker: FakeWorker.created.at(-1)! };
}

describe('putFileInWorker', () => {
  it('sends the write to a module worker and terminates it afterwards', async () => {
    const { writing, worker } = start();

    expect(worker.url.pathname).toMatch(/put-file\.worker\.ts$/);
    expect(worker.options).toEqual({ type: 'module' });
    expect(worker.postMessage).toHaveBeenCalledWith({ key: 'covers/work-1', data });
    expect(worker.terminate).not.toHaveBeenCalled();
    worker.onmessage!({ data: { ok: true } });

    await expect(writing).resolves.toBeUndefined();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('keeps the name of the error', async () => {
    const { writing, worker } = start();
    worker.onmessage!({ data: { ok: false, name: 'QuotaExceededError', message: 'full' } });

    await expect(writing).rejects.toMatchObject({ name: 'QuotaExceededError', message: 'full' });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it.each(['onerror', 'onmessageerror'] as const)('rejects and terminates on %s', async (event) => {
    const { writing, worker } = start();
    worker[event]!();

    await expect(writing).rejects.toThrow();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('rejects and terminates when the request cannot be sent', async () => {
    FakeWorker.postFails = true;
    const { writing, worker } = start();

    await expect(writing).rejects.toThrow('cannot clone');
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('uses a worker of its own for each write', () => {
    start();
    start();

    expect(FakeWorker.created).toHaveLength(2);
  });

  describe('with fake timers', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    it('keeps waiting at 29.9 s and rejects after 30 s without an answer', async () => {
      const { writing, worker } = start();
      let state = 'pending';
      void writing.then(
        () => {
          state = 'resolved';
        },
        () => {
          state = 'rejected';
        },
      );
      const rejection = expect(writing).rejects.toThrow();

      await vi.advanceTimersByTimeAsync(29_900);
      expect(state).toBe('pending');
      expect(worker.terminate).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(100);
      await rejection;
      expect(state).toBe('rejected');
      expect(worker.terminate).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('resolves on an answer before the limit and clears the timer', async () => {
      const { writing, worker } = start();
      await vi.advanceTimersByTimeAsync(29_900);
      worker.onmessage!({ data: { ok: true } });

      await expect(writing).resolves.toBeUndefined();
      expect(worker.terminate).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);

      await vi.advanceTimersByTimeAsync(30_000);
      expect(worker.terminate).toHaveBeenCalledTimes(1);
    });

    it('ignores a late answer, error or message error after the limit', async () => {
      const { writing, worker } = start();
      const rejection = expect(writing).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(30_000);
      await rejection;
      expect(worker.terminate).toHaveBeenCalledTimes(1);

      worker.onmessage!({ data: { ok: true } });
      worker.onmessage!({ data: { ok: false, name: 'QuotaExceededError', message: 'full' } });
      worker.onerror!();
      worker.onmessageerror!();
      await Promise.resolve();

      expect(worker.terminate).toHaveBeenCalledTimes(1);
      await expect(writing).rejects.toThrow();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

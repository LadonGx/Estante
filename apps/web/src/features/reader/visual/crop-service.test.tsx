import { renderHook, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createCropService,
  useCropService,
  type CropRequest,
  type CropResponse,
} from './crop-service';
import type { PageSource } from './types';

const CROP = { left: 0.1, top: 0, right: 0.1, bottom: 0 };
const blob = new Blob(['x']);

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: MessageEvent<CropResponse>) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly asked: CropRequest[] = [];
  terminated = false;

  constructor() {
    FakeWorker.all.push(this);
  }

  postMessage(request: CropRequest): void {
    this.asked.push(request);
  }

  terminate(): void {
    this.terminated = true;
  }

  answer(response: CropResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<CropResponse>);
  }
}

const newService = () => createCropService(() => new FakeWorker() as unknown as Worker);
const alive = () => FakeWorker.all.filter((worker) => !worker.terminated);

beforeEach(() => {
  FakeWorker.all = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('OffscreenCanvas', class {});
  vi.stubGlobal('createImageBitmap', () => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('crop service', () => {
  it('starts no worker before the first request', () => {
    newService();
    expect(FakeWorker.all).toHaveLength(0);
  });

  it('does one page at a time and caches each answer, also "nothing to cut"', () => {
    const service = newService();
    const first = vi.fn();
    const second = vi.fn();
    service.request(0, blob, first);
    service.request(1, blob, second);
    expect(FakeWorker.all).toHaveLength(1);
    const worker = FakeWorker.all[0]!;
    expect(worker.asked).toHaveLength(1);
    expect(service.peek(0)).toBeUndefined();

    worker.answer({ ok: true, crop: CROP });
    expect(first).toHaveBeenCalledTimes(1);
    expect(service.peek(0)).toEqual(CROP);
    expect(worker.asked).toHaveLength(2);

    worker.answer({ ok: true, crop: null });
    expect(second).toHaveBeenCalledTimes(1);
    expect(service.peek(1)).toBeNull();

    service.request(0, blob, first);
    service.request(1, blob, second);
    expect(worker.asked).toHaveLength(2);
  });

  it('asks once for a page wanted twice and tells both', () => {
    const service = newService();
    const one = vi.fn();
    const two = vi.fn();
    service.request(0, blob, one);
    const cancel = service.request(0, blob, two);
    expect(FakeWorker.all[0]!.asked).toHaveLength(1);
    cancel();
    FakeWorker.all[0]!.answer({ ok: true, crop: CROP });
    expect(one).toHaveBeenCalledTimes(1);
    expect(two).not.toHaveBeenCalled();
  });

  it('drops from the queue a page that left the window, and keeps a late answer', () => {
    const service = newService();
    const late = vi.fn();
    const cancelRunning = service.request(0, blob, late);
    const cancelWaiting = service.request(1, blob, vi.fn());
    service.request(2, blob, vi.fn());
    cancelRunning();
    cancelWaiting();

    const worker = FakeWorker.all[0]!;
    worker.answer({ ok: true, crop: CROP });
    expect(late).not.toHaveBeenCalled();
    expect(service.peek(0)).toEqual(CROP);
    // Page 1 left the queue: page 2 is next.
    expect(worker.asked).toHaveLength(2);
    worker.answer({ ok: true, crop: null });
    expect(service.peek(1)).toBeUndefined();
    expect(service.peek(2)).toBeNull();
  });

  it.each([
    ['an answer that failed', (worker: FakeWorker) => worker.answer({ ok: false })],
    ['a worker error', (worker: FakeWorker) => worker.onerror?.()],
    ['a message that cannot be read', (worker: FakeWorker) => worker.onmessageerror?.()],
    ['10 s without an answer', () => vi.advanceTimersByTime(10_000)],
  ])('gives up on a page after %s and uses a new worker', (_name, breakIt) => {
    vi.useFakeTimers();
    const service = newService();
    const done = vi.fn();
    service.request(0, blob, done);
    service.request(1, blob, vi.fn());
    const first = FakeWorker.all[0]!;
    breakIt(first);

    expect(first.terminated).toBe(true);
    expect(done).toHaveBeenCalledTimes(1);
    expect(service.peek(0)).toBeNull();
    expect(FakeWorker.all).toHaveLength(2);
    expect(FakeWorker.all[1]!.asked).toHaveLength(1);
  });

  it('does not count 10 s across two pages', () => {
    vi.useFakeTimers();
    const service = newService();
    service.request(0, blob, vi.fn());
    service.request(1, blob, vi.fn());
    vi.advanceTimersByTime(9_000);
    FakeWorker.all[0]!.answer({ ok: true, crop: CROP });
    vi.advanceTimersByTime(9_000);
    expect(FakeWorker.all[0]!.terminated).toBe(false);
  });

  it('gives no crop when the worker cannot even start', () => {
    const service = createCropService(() => {
      throw new Error('blocked');
    });
    service.request(0, blob, vi.fn());
    expect(service.peek(0)).toBeNull();
  });

  it('stop ends the worker and the queue, keeps the answers and can start again', () => {
    vi.useFakeTimers();
    const service = newService();
    service.request(0, blob, vi.fn());
    FakeWorker.all[0]!.answer({ ok: true, crop: CROP });
    service.request(1, blob, vi.fn());
    service.request(2, blob, vi.fn());
    service.stop();
    expect(alive()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(service.peek(0)).toEqual(CROP);

    service.request(2, blob, vi.fn());
    expect(alive()).toHaveLength(1);
    expect(alive()[0]!.asked).toHaveLength(1);
  });

  it('does nothing where there is no OffscreenCanvas', () => {
    vi.stubGlobal('OffscreenCanvas', undefined);
    const service = newService();
    const done = vi.fn();
    service.request(0, blob, done);
    expect(FakeWorker.all).toHaveLength(0);
    expect(service.peek(0)).toBeUndefined();
    expect(done).not.toHaveBeenCalled();
  });
});

describe('useCropService', () => {
  const source = (): PageSource => ({ total: 1, load: () => Promise.resolve(blob) });

  it('keeps one service while the file is open and a new one for another file', () => {
    const file = source();
    const { result, rerender } = renderHook(
      ({ current, enabled }) => useCropService(current, enabled),
      { initialProps: { current: file, enabled: true } },
    );
    const service = result.current;
    rerender({ current: file, enabled: false });
    rerender({ current: file, enabled: true });
    expect(result.current).toBe(service);
    rerender({ current: source(), enabled: true });
    expect(result.current).not.toBe(service);
  });

  it('stops when the option is turned off and on unmount', () => {
    const file = source();
    const { result, rerender, unmount } = renderHook(
      ({ enabled }) => useCropService(file, enabled),
      { initialProps: { enabled: true } },
    );
    const stop = vi.spyOn(result.current, 'stop');
    rerender({ enabled: false });
    expect(stop).toHaveBeenCalledTimes(1);
    unmount();
    expect(stop.mock.calls.length).toBeGreaterThan(1);
  });
});

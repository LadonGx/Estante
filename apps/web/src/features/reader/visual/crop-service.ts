// The crop of the pages of one open file: one worker, one page at a time, one answer per page.
import { createContext, useEffect, useState } from 'react';
import type { CropRect } from './page-size';
import type { PageSource } from './types';

const CROP_TIMEOUT_MS = 10_000;

export interface CropRequest {
  blob: Blob;
}

export type CropResponse = { ok: true; crop: CropRect | null } | { ok: false };

export interface CropService {
  /** `undefined` = not looked for yet; `null` = nothing to cut. */
  peek(pageIndex: number): CropRect | null | undefined;
  /**
   * Queues the page. `onDone` runs when its answer is in `peek`. The returned function takes the
   * page out of the queue; an answer already on its way is still kept.
   */
  request(pageIndex: number, blob: Blob, onDone: () => void): () => void;
  /** Ends the worker and empties the queue. The answers stay; a later request starts again. */
  stop(): void;
}

interface Job {
  readonly pageIndex: number;
  readonly blob: Blob;
  readonly listeners: Set<() => void>;
}

/** Without these the option does nothing (old Safari has no `OffscreenCanvas`). */
export function canCrop(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap === 'function'
  );
}

function createCropWorker(): Worker {
  return new Worker(new URL('./crop.worker.ts', import.meta.url), { type: 'module' });
}

export function createCropService(createWorker: () => Worker = createCropWorker): CropService {
  const cache = new Map<number, CropRect | null>();
  let queue: Job[] = [];
  let running: Job | null = null;
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function endWorker(): void {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }

  function finish(crop: CropRect | null): void {
    const job = running;
    if (job === null) return;
    clearTimeout(timer);
    running = null;
    cache.set(job.pageIndex, crop);
    for (const listener of job.listeners) listener();
    next();
  }

  /** No crop for this page, and a new worker for the next one. Nothing is told to the person. */
  function fail(): void {
    endWorker();
    finish(null);
  }

  function next(): void {
    if (running !== null) return;
    const job = queue.shift();
    if (job === undefined) return;
    running = job;
    try {
      if (worker === null) {
        worker = createWorker();
        worker.onmessage = (event: MessageEvent<CropResponse>) => {
          if (event.data.ok) finish(event.data.crop);
          else fail();
        };
        worker.onerror = fail;
        worker.onmessageerror = fail;
      }
      timer = setTimeout(fail, CROP_TIMEOUT_MS);
      const request: CropRequest = { blob: job.blob };
      worker.postMessage(request);
    } catch {
      fail();
    }
  }

  return {
    peek: (pageIndex) => cache.get(pageIndex),

    request(pageIndex, blob, onDone) {
      if (cache.has(pageIndex) || !canCrop()) return () => undefined;
      let job =
        running?.pageIndex === pageIndex
          ? running
          : queue.find((waiting) => waiting.pageIndex === pageIndex);
      if (job === undefined) {
        job = { pageIndex, blob, listeners: new Set() };
        queue.push(job);
      }
      job.listeners.add(onDone);
      next();

      return () => {
        job.listeners.delete(onDone);
        if (job.listeners.size === 0) queue = queue.filter((waiting) => waiting !== job);
      };
    },

    stop() {
      endWorker();
      running = null;
      queue = [];
    },
  };
}

/** The service of the open reader, for `usePageImage`; `null` outside it. */
export const CropServiceContext = createContext<CropService | null>(null);

/**
 * One service per open file. Its worker ends when the reader closes and when the option is turned
 * off; turning it on again finds the answers it had.
 */
export function useCropService(source: PageSource, enabled: boolean): CropService {
  const [held, setHeld] = useState(() => ({ source, service: createCropService() }));
  if (held.source !== source) setHeld({ source, service: createCropService() });
  const { service } = held;

  useEffect(() => () => service.stop(), [service]);
  useEffect(() => {
    if (!enabled) service.stop();
  }, [enabled, service]);

  return service;
}

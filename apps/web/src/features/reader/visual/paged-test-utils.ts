// Shared by the tests of the paged views: an in-memory page source and images that "decode".
import { act, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import type { PageSource } from './types';

export class FakeSource implements PageSource {
  readonly total: number;
  readonly calls: number[] = [];
  /** Pages whose load stays pending until `release`. */
  private readonly held = new Set<number>();
  private readonly waiting = new Map<number, () => void>();
  private readonly failing = new Set<number>();

  constructor(total: number) {
    this.total = total;
  }

  hold(...pages: number[]): void {
    for (const page of pages) this.held.add(page);
  }

  release(...pages: number[]): void {
    for (const page of pages) {
      this.held.delete(page);
      this.waiting.get(page)?.();
      this.waiting.delete(page);
    }
  }

  fail(page: number): void {
    this.failing.add(page);
  }

  heal(page: number): void {
    this.failing.delete(page);
  }

  load(pageIndex: number, signal: AbortSignal): Promise<Blob> {
    this.calls.push(pageIndex);
    return new Promise<Blob>((resolve, reject) => {
      const settle = (): void => {
        if (this.failing.has(pageIndex)) reject(new Error(`Page ${pageIndex} failed`));
        else resolve(new Blob([`page-${pageIndex}`], { type: `page/${pageIndex}` }));
      };
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
        once: true,
      });
      if (this.held.has(pageIndex)) this.waiting.set(pageIndex, settle);
      else settle();
    });
  }
}

/** Object URLs named after their page; returns the ones still alive. */
export function stubObjectUrls(): { alive: Set<string>; restore(): void } {
  const alive = new Set<string>();
  const create = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  const revoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  let serial = 0;
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn((blob: Blob) => {
      serial += 1;
      const url = `blob:${blob.type}#${serial}`;
      alive.add(url);
      return url;
    }),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn((url: string) => alive.delete(url)),
  });
  return {
    alive,
    restore() {
      if (create) Object.defineProperty(URL, 'createObjectURL', create);
      else Reflect.deleteProperty(URL, 'createObjectURL');
      if (revoke) Object.defineProperty(URL, 'revokeObjectURL', revoke);
      else Reflect.deleteProperty(URL, 'revokeObjectURL');
    },
  };
}

export function pageOfImage(image: Element): number {
  return Number(/page\/(\d+)/.exec(image.getAttribute('src') ?? '')?.[1]);
}

export type NaturalSize = readonly [width: number, height: number];

/** jsdom decodes nothing: the natural size is given by hand. */
export function loadImage(image: Element, [width, height]: NaturalSize): void {
  Object.defineProperty(image, 'naturalWidth', { configurable: true, value: width });
  Object.defineProperty(image, 'naturalHeight', { configurable: true, value: height });
  image.setAttribute('data-decoded', '');
  fireEvent.load(image);
}

/** Lets every page that can arrive arrive and decode. */
export async function decodeAll(sizeOf: (page: number) => NaturalSize): Promise<void> {
  for (;;) {
    await act(async () => undefined);
    const pending = document.querySelectorAll('img:not([data-decoded])');
    if (pending.length === 0) return;
    for (const image of pending) loadImage(image, sizeOf(pageOfImage(image)));
  }
}

/** The pages on screen, in the order of the DOM. */
export function shownPages(): number[] {
  return Array.from(document.querySelectorAll('[data-shown="true"] img'), pageOfImage);
}

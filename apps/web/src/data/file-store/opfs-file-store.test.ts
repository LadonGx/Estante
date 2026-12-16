import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFileStore, setFileStore } from './index';
import { isOpfsAvailable, OpfsFileStore } from './opfs-file-store';
import { MemoryFileStore } from './memory-file-store';

// The real OPFS round-trip (50 MB written from a worker) cannot run in jsdom: it is verified in a
// browser. These tests cover what is observable without OPFS.

afterEach(() => {
  vi.unstubAllGlobals();
  setFileStore(null);
});

describe('OpfsFileStore', () => {
  it('rejects put on the main thread with a clear error', async () => {
    await expect(new OpfsFileStore().put('files/a.cbz', new Blob(['x']))).rejects.toThrow(
      /Web Worker/,
    );
  });

  it('reports usage from navigator.storage.estimate()', async () => {
    vi.stubGlobal('navigator', {
      storage: { estimate: async () => ({ usage: 1234, quota: 5000 }) },
    });
    expect(await new OpfsFileStore().usage()).toEqual({ usedBytes: 1234, quotaBytes: 5000 });
  });

  it('reports a null quota when the browser does not know it', async () => {
    vi.stubGlobal('navigator', { storage: { estimate: async () => ({ usage: 10 }) } });
    expect(await new OpfsFileStore().usage()).toEqual({ usedBytes: 10, quotaBytes: null });
  });
});

describe('isOpfsAvailable', () => {
  it('is false when navigator.storage.getDirectory is missing (jsdom)', async () => {
    expect(await isOpfsAvailable()).toBe(false);
  });

  it('is false when getDirectory throws', async () => {
    vi.stubGlobal('navigator', {
      storage: {
        getDirectory: async () => {
          throw new DOMException('denied', 'SecurityError');
        },
      },
    });
    expect(await isOpfsAvailable()).toBe(false);
  });

  it('is true when getDirectory resolves', async () => {
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => ({}) } });
    expect(await isOpfsAvailable()).toBe(true);
  });
});

describe('FileStore registry', () => {
  it('lazily returns the OPFS implementation and lets tests replace it', () => {
    expect(getFileStore()).toBeInstanceOf(OpfsFileStore);
    expect(getFileStore()).toBe(getFileStore());

    const memory = new MemoryFileStore();
    setFileStore(memory);
    expect(getFileStore()).toBe(memory);

    setFileStore(null);
    expect(getFileStore()).toBeInstanceOf(OpfsFileStore);
  });
});

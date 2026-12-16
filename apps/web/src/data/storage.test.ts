import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensurePersistentStorage, resetPersistentStorageRequestForTests } from './storage';

beforeEach(() => {
  resetPersistentStorageRequestForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubStorage(storage: Partial<StorageManager> | undefined): void {
  vi.stubGlobal('navigator', { storage });
}

describe('ensurePersistentStorage', () => {
  it('returns true without asking when storage is already persistent', async () => {
    const persist = vi.fn(async () => true);
    stubStorage({ persisted: async () => true, persist });
    expect(await ensurePersistentStorage()).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it('asks the browser and returns its answer', async () => {
    const persist = vi.fn(async () => true);
    stubStorage({ persisted: async () => false, persist });
    expect(await ensurePersistentStorage()).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('returns false when the browser declines', async () => {
    stubStorage({ persisted: async () => false, persist: async () => false });
    expect(await ensurePersistentStorage()).toBe(false);
  });

  it('calls persist() only once per session', async () => {
    const persist = vi.fn(async () => false);
    stubStorage({ persisted: async () => false, persist });
    await ensurePersistentStorage();
    await ensurePersistentStorage();
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('returns false when the API is missing', async () => {
    stubStorage(undefined);
    expect(await ensurePersistentStorage()).toBe(false);
    stubStorage({});
    expect(await ensurePersistentStorage()).toBe(false);
  });

  it('returns false when persist() rejects', async () => {
    stubStorage({
      persisted: async () => false,
      persist: async () => {
        throw new Error('nope');
      },
    });
    expect(await ensurePersistentStorage()).toBe(false);
  });
});

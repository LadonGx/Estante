import { describe, expect, it } from 'vitest';
import { coverKey, fileKey } from './file-store';
import { describeFileStoreContract } from './file-store.contract';
import { MemoryFileStore } from './memory-file-store';

describeFileStoreContract('MemoryFileStore', () => new MemoryFileStore(), { exactUsage: true });

describe('MemoryFileStore double', () => {
  it('records the calls in order', async () => {
    const store = new MemoryFileStore();
    await store.put('files/a.cbz', new Blob(['x']));
    await store.get('files/a.cbz');
    await store.delete('files/a.cbz');
    await store.usage();

    expect(store.calls).toEqual([
      { method: 'put', key: 'files/a.cbz' },
      { method: 'get', key: 'files/a.cbz' },
      { method: 'delete', key: 'files/a.cbz' },
      { method: 'usage', key: null },
    ]);
  });

  it('names the returned file after the key', async () => {
    const store = new MemoryFileStore();
    await store.put('files/a.cbz', new Blob(['x'], { type: 'application/vnd.comicbook+zip' }));
    const file = await store.get('files/a.cbz');
    expect(file.name).toBe('a.cbz');
    expect(file.type).toBe('application/vnd.comicbook+zip');
  });
});

describe('key helpers', () => {
  it('builds file and cover keys', () => {
    expect(fileKey('abc', 'cbz')).toBe('files/abc.cbz');
    expect(fileKey('abc', 'epub')).toBe('files/abc.epub');
    expect(coverKey('abc')).toBe('covers/abc');
  });
});

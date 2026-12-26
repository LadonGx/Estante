import { describe, expect, it } from 'vitest';
import type { FileStore } from './file-store';

export interface FileStoreContractOptions {
  /** `usage()` is exact (in-memory double). Browser estimates are not. Default: `false`. */
  exactUsage?: boolean;
}

/** jsdom's `Blob` has no `text()`: read through `FileReader`. */
export function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

/** Behavior every `FileStore` implementation must have. */
export function describeFileStoreContract(
  name: string,
  createStore: () => FileStore | Promise<FileStore>,
  options: FileStoreContractOptions = {},
): void {
  describe(`FileStore contract: ${name}`, () => {
    it('round-trips a blob through put and get', async () => {
      const store = await createStore();
      await store.put('files/a.cbz', new Blob(['hello world']));

      const file = await store.get('files/a.cbz');
      expect(file).toBeInstanceOf(File);
      expect(file.size).toBe(11);
      expect(await readBlobText(file)).toBe('hello world');
    });

    it('supports random access on the returned file', async () => {
      const store = await createStore();
      await store.put('files/a.pdf', new Blob(['0123456789']));

      const file = await store.get('files/a.pdf');
      expect(await readBlobText(file.slice(3, 7))).toBe('3456');
    });

    it('keeps keys in separate namespaces', async () => {
      const store = await createStore();
      await store.put('files/x.cbz', new Blob(['file']));
      await store.put('covers/x', new Blob(['cover']));

      expect(await readBlobText(await store.get('files/x.cbz'))).toBe('file');
      expect(await readBlobText(await store.get('covers/x'))).toBe('cover');
    });

    it('replaces the content when putting an existing key', async () => {
      const store = await createStore();
      await store.put('files/a.cbz', new Blob(['a much longer first content']));
      await store.put('files/a.cbz', new Blob(['short']));

      const file = await store.get('files/a.cbz');
      expect(file.size).toBe(5);
      expect(await readBlobText(file)).toBe('short');
    });

    it('rejects get for a missing key', async () => {
      const store = await createStore();
      await expect(store.get('files/missing.cbz')).rejects.toMatchObject({ name: 'NotFoundError' });
    });

    it('deletes a stored key', async () => {
      const store = await createStore();
      await store.put('files/a.cbz', new Blob(['data']));
      await store.delete('files/a.cbz');
      await expect(store.get('files/a.cbz')).rejects.toThrow();
    });

    it('resolves when deleting a missing key', async () => {
      const store = await createStore();
      await expect(store.delete('files/never-existed.cbz')).resolves.toBeUndefined();
    });

    it('reports usage', async () => {
      const store = await createStore();
      const before = await store.usage();
      await store.put('files/a.cbz', new Blob(['12345']));
      const after = await store.usage();

      expect(before.usedBytes).toBeGreaterThanOrEqual(0);
      expect(after.quotaBytes === null || after.quotaBytes >= 0).toBe(true);
      if (options.exactUsage) {
        expect(after.usedBytes - before.usedBytes).toBe(5);
      }
    });
  });
}

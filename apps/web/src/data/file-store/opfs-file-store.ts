import type { FileStore, FileStoreUsage } from './file-store';

// No DOM-only globals at module top level: this module is imported from a module Worker.

/** The synchronous handle API, available only inside a Worker. */
interface SyncAccessHandle {
  write(buffer: BufferSource, options?: { at?: number }): number;
  truncate(newSize: number): void;
  flush(): void;
  close(): void;
}

interface SyncCapableFileHandle {
  createSyncAccessHandle?: () => Promise<SyncAccessHandle>;
}

function isWorkerScope(): boolean {
  const scope = globalThis as { WorkerGlobalScope?: unknown };
  return (
    typeof scope.WorkerGlobalScope === 'function' && globalThis instanceof scope.WorkerGlobalScope
  );
}

function isNotFoundError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'NotFoundError';
}

/** Whether OPFS can be used (it is missing or throws in some private-browsing modes). */
export async function isOpfsAvailable(): Promise<boolean> {
  try {
    await navigator.storage.getDirectory();
    return true;
  } catch {
    return false;
  }
}

/** `files/abc.cbz` -> directories `['files']` and file name `abc.cbz`. */
function splitKey(key: string): { directories: string[]; name: string } {
  const parts = key.split('/').filter((part) => part.length > 0);
  const name = parts.pop();
  if (name === undefined) {
    throw new Error(`Invalid FileStore key: "${key}"`);
  }
  return { directories: parts, name };
}

async function resolveDirectory(
  directories: string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle> {
  let directory = await navigator.storage.getDirectory();
  for (const part of directories) {
    directory = await directory.getDirectoryHandle(part, { create });
  }
  return directory;
}

/** Streams the blob into the handle in chunks, so large files never sit fully in memory. */
async function writeBlob(handle: SyncAccessHandle, data: Blob): Promise<void> {
  handle.truncate(0);
  const reader = data.stream().getReader();
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    let written = 0;
    while (written < value.byteLength) {
      const chunk = written === 0 ? value : value.subarray(written);
      const count = handle.write(chunk, { at: offset });
      if (count <= 0) {
        throw new Error('OPFS write made no progress');
      }
      written += count;
      offset += count;
    }
  }
  handle.flush();
}

export class OpfsFileStore implements FileStore {
  async put(key: string, data: Blob): Promise<void> {
    if (!isWorkerScope()) {
      throw new Error(
        'OpfsFileStore.put must run inside a Web Worker: createSyncAccessHandle() is not available on the main thread',
      );
    }
    const { directories, name } = splitKey(key);
    const directory = await resolveDirectory(directories, true);
    const fileHandle = await directory.getFileHandle(name, { create: true });
    const createSyncAccessHandle = (fileHandle as unknown as SyncCapableFileHandle)
      .createSyncAccessHandle;
    if (typeof createSyncAccessHandle !== 'function') {
      throw new Error('createSyncAccessHandle() is not supported by this browser');
    }

    const handle = await createSyncAccessHandle.call(fileHandle);
    try {
      await writeBlob(handle, data);
    } catch (error) {
      handle.close();
      // Do not leave a truncated file behind.
      await directory.removeEntry(name).catch(() => undefined);
      throw error;
    }
    handle.close();
  }

  async get(key: string): Promise<File> {
    const { directories, name } = splitKey(key);
    const directory = await resolveDirectory(directories, false);
    const fileHandle = await directory.getFileHandle(name);
    return fileHandle.getFile();
  }

  async delete(key: string): Promise<void> {
    const { directories, name } = splitKey(key);
    try {
      const directory = await resolveDirectory(directories, false);
      await directory.removeEntry(name);
    } catch (error) {
      if (!isNotFoundError(error)) throw error;
    }
  }

  async usage(): Promise<FileStoreUsage> {
    const estimate = await navigator.storage.estimate();
    return { usedBytes: estimate.usage ?? 0, quotaBytes: estimate.quota ?? null };
  }
}

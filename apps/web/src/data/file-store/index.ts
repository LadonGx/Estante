import type { FileStore } from './file-store';
import { OpfsFileStore } from './opfs-file-store';

export { coverKey, fileKey, type FileStore, type FileStoreUsage } from './file-store';
export { isOpfsAvailable } from './opfs-file-store';

let current: FileStore | null = null;

/** The app-wide `FileStore`: OPFS unless replaced (tests, future Android implementation). */
export function getFileStore(): FileStore {
  current ??= new OpfsFileStore();
  return current;
}

/** Replaces the app-wide `FileStore`; `null` restores the lazy OPFS default. */
export function setFileStore(store: FileStore | null): void {
  current = store;
}

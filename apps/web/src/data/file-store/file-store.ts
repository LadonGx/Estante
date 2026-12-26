import type { FileFormat } from '@estante/shared';

export interface FileStoreUsage {
  usedBytes: number;
  /** `null` when the browser does not report a quota. */
  quotaBytes: number | null;
}

/** Binary storage for imported files and covers. Keys look like `files/<id>.<format>`. */
export interface FileStore {
  /** Worker only (OPFS `createSyncAccessHandle`). Replaces any existing content for the key. */
  put(key: string, data: Blob): Promise<void>;
  /**
   * Must allow random access (zip.js `BlobReader`, pdf.js). Rejects with an error named
   * `NotFoundError` when the key does not exist.
   */
  get(key: string): Promise<File>;
  /** Resolves when the key does not exist. */
  delete(key: string): Promise<void>;
  usage(): Promise<FileStoreUsage>;
}

export function fileKey(workFileId: string, format: FileFormat): string {
  return `files/${workFileId}.${format}`;
}

/** Thumbnail key: WebP, or JPEG where the browser cannot encode WebP. */
export function coverKey(workFileId: string): string {
  return `covers/${workFileId}`;
}

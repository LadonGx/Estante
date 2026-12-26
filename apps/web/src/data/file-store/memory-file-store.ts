import type { FileStore, FileStoreUsage } from './file-store';

export interface FileStoreCall {
  method: 'put' | 'get' | 'delete' | 'usage';
  key: string | null;
}

export interface MemoryFileStoreOptions {
  /** Runs at the start of every `delete`; may throw or reject to simulate a failing blob delete. */
  onDelete?: (key: string) => void | Promise<void>;
}

/** In-memory `FileStore` double: same interface, plus a `calls` log for call-order assertions. */
export class MemoryFileStore implements FileStore {
  readonly calls: FileStoreCall[] = [];
  private readonly blobs = new Map<string, Blob>();

  constructor(private readonly options: MemoryFileStoreOptions = {}) {}

  async put(key: string, data: Blob): Promise<void> {
    this.calls.push({ method: 'put', key });
    this.blobs.set(key, data);
  }

  async get(key: string): Promise<File> {
    this.calls.push({ method: 'get', key });
    const blob = this.blobs.get(key);
    if (!blob) {
      // The same error name OPFS uses: callers tell a missing key from a failed lookup by it.
      throw new DOMException(`File not found: ${key}`, 'NotFoundError');
    }
    const name = key.split('/').pop() ?? key;
    return new File([blob], name, { type: blob.type });
  }

  async delete(key: string): Promise<void> {
    this.calls.push({ method: 'delete', key });
    await this.options.onDelete?.(key);
    this.blobs.delete(key);
  }

  async usage(): Promise<FileStoreUsage> {
    this.calls.push({ method: 'usage', key: null });
    let usedBytes = 0;
    for (const blob of this.blobs.values()) usedBytes += blob.size;
    return { usedBytes, quotaBytes: null };
  }

  has(key: string): boolean {
    return this.blobs.has(key);
  }

  keys(): string[] {
    return [...this.blobs.keys()];
  }

  deletedKeys(): string[] {
    return this.calls.filter((call) => call.method === 'delete').map((call) => call.key ?? '');
  }
}

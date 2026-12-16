import { createSHA256 } from 'hash-wasm';

/**
 * Streaming SHA-256 (hex) of a blob: constant memory, one `update` per chunk of `blob.stream()`.
 * `onProgress` receives a fraction between 0 and 1 after every chunk.
 */
export async function sha256OfBlob(
  blob: Blob,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  const hasher = await createSHA256();
  hasher.init();

  const reader = blob.stream().getReader();
  let processed = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hasher.update(value);
      processed += value.byteLength;
      onProgress?.(blob.size === 0 ? 1 : processed / blob.size);
    }
  } finally {
    reader.releaseLock();
  }
  return hasher.digest('hex');
}

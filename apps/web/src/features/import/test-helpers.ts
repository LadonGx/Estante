import { BlobReader, BlobWriter, Uint8ArrayWriter, ZipReader, ZipWriter } from '@zip.js/zip.js';
import { readFileSync } from 'node:fs';

/** Loads a committed fixture as a `File` (name = fixture name, so extension checks would show). */
export function loadFixture(name: string): File {
  const bytes = readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url));
  return new File([new Uint8Array(bytes)], name);
}

export interface ZipSpecEntry {
  name: string;
  data: string | Uint8Array;
}

/** Builds a STORE zip in memory from `[name, data]` pairs, in the given order. */
export async function makeZip(entries: readonly ZipSpecEntry[]): Promise<File> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), {
    level: 0,
    useWebWorkers: false,
  });
  for (const { name, data } of entries) {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    await writer.add(name, new BlobReader(new Blob([new Uint8Array(bytes)])), {
      level: 0,
      useWebWorkers: false,
    });
  }
  return new File([await writer.close()], 'generated.zip');
}

/** Entry names and bytes of a zip, in the physical order of its central directory. */
export async function readZipEntries(
  blob: Blob,
): Promise<{ name: string; bytes: Uint8Array; method: number }[]> {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  const result: { name: string; bytes: Uint8Array; method: number }[] = [];
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue;
    result.push({
      name: entry.filename,
      bytes: await entry.getData(new Uint8ArrayWriter()),
      method: entry.compressionMethod,
    });
  }
  await reader.close();
  return result;
}

/** Deterministic fake image bytes (the readers never decode them). */
export function fakeImage(seed: number, length = 16): Uint8Array {
  return Uint8Array.from({ length }, (_, index) => (seed * 31 + index) % 256);
}

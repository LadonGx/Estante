// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { sha256OfBlob } from './hash';

function oneShot(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** A blob whose `stream()` yields chunks of exactly `chunkSize` bytes. */
function chunkedBlob(bytes: Uint8Array, chunkSize: number): Blob {
  const blob = new Blob([new Uint8Array(bytes)]);
  blob.stream = () =>
    new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) {
        for (let offset = 0; offset < bytes.length; offset += chunkSize) {
          controller.enqueue(new Uint8Array(bytes.subarray(offset, offset + chunkSize)));
        }
        controller.close();
      },
    });
  return blob;
}

describe('sha256OfBlob', () => {
  const bytes = Uint8Array.from({ length: 100_003 }, (_, index) => (index * 7 + 3) % 251);

  it.each([1, 7, 64, 4096, 65_536, 200_000])(
    'equals a one-shot hash with %i-byte chunks',
    async (chunkSize) => {
      expect(await sha256OfBlob(chunkedBlob(bytes, chunkSize))).toBe(oneShot(bytes));
    },
  );

  it('hashes an empty blob', async () => {
    expect(await sha256OfBlob(new Blob([]))).toBe(oneShot(new Uint8Array()));
  });

  it('reports increasing progress ending at 1', async () => {
    const fractions: number[] = [];
    await sha256OfBlob(chunkedBlob(bytes, 10_000), (fraction) => fractions.push(fraction));
    expect(fractions.length).toBeGreaterThan(1);
    expect([...fractions].sort((a, b) => a - b)).toEqual(fractions);
    expect(fractions[fractions.length - 1]).toBe(1);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeThumbnail, THUMBNAIL_WIDTH } from './cover';

interface CanvasCall {
  width: number;
  height: number;
  drawn: { width: number; height: number } | null;
  converted: { type: string; quality?: number }[];
}

describe('makeThumbnail', () => {
  let canvases: CanvasCall[];
  let close: ReturnType<typeof vi.fn>;
  let convertResults: Blob[];

  function stubBitmap(width: number, height: number): void {
    close = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width, height, close })),
    );
  }

  beforeEach(() => {
    canvases = [];
    convertResults = [new Blob(['w'], { type: 'image/webp' })];
    close = vi.fn();

    class FakeOffscreenCanvas {
      private readonly call: CanvasCall;

      constructor(width: number, height: number) {
        this.call = { width, height, drawn: null, converted: [] };
        canvases.push(this.call);
      }

      getContext(): unknown {
        return {
          imageSmoothingQuality: 'low',
          drawImage: (_bitmap: unknown, _x: number, _y: number, w: number, h: number) => {
            this.call.drawn = { width: w, height: h };
          },
        };
      }

      async convertToBlob(options: { type: string; quality?: number }): Promise<Blob> {
        this.call.converted.push(options);
        const next = convertResults.shift();
        if (!next) throw new Error('no more blobs');
        return next;
      }
    }

    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('never upscales a source narrower than the thumbnail width', async () => {
    stubBitmap(200, 300);

    const blob = await makeThumbnail(new Blob(['img']));

    expect(blob).not.toBeNull();
    expect(canvases[0]).toMatchObject({ width: 200, height: 300 });
    expect(canvases[0]?.drawn).toEqual({ width: 200, height: 300 });
  });

  it('downscales wide sources to 400 px keeping the aspect ratio', async () => {
    stubBitmap(1200, 1800);

    await makeThumbnail(new Blob(['img']));

    expect(THUMBNAIL_WIDTH).toBe(400);
    expect(canvases[0]).toMatchObject({ width: 400, height: 600 });
    expect(canvases[0]?.drawn).toEqual({ width: 400, height: 600 });
  });

  it('rounds the height and keeps at least one pixel', async () => {
    stubBitmap(1000, 1001);
    await makeThumbnail(new Blob(['img']));
    expect(canvases[0]).toMatchObject({ width: 400, height: 400 });

    convertResults = [new Blob(['w'], { type: 'image/webp' })];
    stubBitmap(4000, 1);
    await makeThumbnail(new Blob(['img']));
    expect(canvases[1]).toMatchObject({ width: 400, height: 1 });
  });

  it('returns the WebP blob when the browser can encode it', async () => {
    stubBitmap(800, 1200);

    const blob = await makeThumbnail(new Blob(['img']));

    expect(blob?.type).toBe('image/webp');
    expect(canvases[0]?.converted).toEqual([{ type: 'image/webp' }]);
  });

  it('falls back to JPEG quality 0.85 when the browser returns another type', async () => {
    convertResults = [
      new Blob(['p'], { type: 'image/png' }),
      new Blob(['j'], { type: 'image/jpeg' }),
    ];
    stubBitmap(800, 1200);

    const blob = await makeThumbnail(new Blob(['img']));

    expect(blob?.type).toBe('image/jpeg');
    expect(canvases[0]?.converted).toEqual([
      { type: 'image/webp' },
      { type: 'image/jpeg', quality: 0.85 },
    ]);
  });

  it('returns null when createImageBitmap throws', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        throw new Error('unsupported image');
      }),
    );

    await expect(makeThumbnail(new Blob(['img']))).resolves.toBeNull();
    expect(canvases).toHaveLength(0);
  });

  it('returns null for a 0x0 bitmap and still closes it', async () => {
    stubBitmap(0, 0);

    await expect(makeThumbnail(new Blob(['img']))).resolves.toBeNull();

    expect(close).toHaveBeenCalledTimes(1);
    expect(canvases).toHaveLength(0);
  });

  it('closes the bitmap on success, on fallback and when encoding fails', async () => {
    stubBitmap(800, 1200);
    await makeThumbnail(new Blob(['img']));
    expect(close).toHaveBeenCalledTimes(1);

    convertResults = [
      new Blob(['p'], { type: 'image/png' }),
      new Blob(['j'], { type: 'image/jpeg' }),
    ];
    stubBitmap(800, 1200);
    await makeThumbnail(new Blob(['img']));
    expect(close).toHaveBeenCalledTimes(1);

    convertResults = [];
    stubBitmap(800, 1200);
    await expect(makeThumbnail(new Blob(['img']))).resolves.toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

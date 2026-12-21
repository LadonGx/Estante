import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { measureChWidthPx } from './book-fonts';

function okResponse(body = 'font-bytes'): Response {
  return {
    ok: true,
    status: 200,
    blob: async () => new Blob([body], { type: 'font/woff2' }),
  } as unknown as Response;
}

function errorResponse(status: number): Response {
  return {
    ok: false,
    status,
    blob: async () => new Blob([]),
  } as unknown as Response;
}

describe('loadBookFonts', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
  let createObjectURL: ReturnType<typeof vi.fn<(blob: Blob) => string>>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let blobCounter = 0;

  beforeEach(() => {
    vi.resetModules();
    blobCounter = 0;
    createObjectURL = vi.fn((blob: Blob) => {
      blobCounter += 1;
      return `blob:http://localhost/book-font-${blobCounter}-${blob.size}`;
    });
    revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revokeObjectURL as unknown as typeof URL.revokeObjectURL;
  });

  afterEach(() => {
    if (typeof originalCreateObjectURL === 'function') {
      URL.createObjectURL = originalCreateObjectURL;
    } else {
      Reflect.deleteProperty(URL, 'createObjectURL');
    }
    if (typeof originalRevokeObjectURL === 'function') {
      URL.revokeObjectURL = originalRevokeObjectURL;
    } else {
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
    if (originalFonts) {
      Object.defineProperty(document, 'fonts', originalFonts);
    } else {
      Reflect.deleteProperty(document, 'fonts');
    }
    vi.unstubAllGlobals();
  });

  it('fetches each of the four fonts once and returns the same promise on every call', async () => {
    const requested: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      requested.push(String(input));
      return okResponse();
    });
    vi.stubGlobal('fetch', fetchMock);
    const { loadBookFonts } = await import('./book-fonts');

    const first = loadBookFonts();
    const second = loadBookFonts();
    expect(second).toBe(first);

    const fonts = await first;
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(new Set(requested).size).toBe(4);
    for (const sourceUrl of requested) {
      expect(sourceUrl.length).toBeGreaterThan(0);
    }

    expect(Object.keys(fonts).sort()).toEqual([
      'jakartaItalic',
      'jakartaNormal',
      'literataItalic',
      'literataNormal',
    ]);
    for (const url of Object.values(fonts)) {
      expect(url.startsWith('blob:')).toBe(true);
    }
    expect(new Set(Object.values(fonts)).size).toBe(4);
    expect(createObjectURL).toHaveBeenCalledTimes(4);
    expect(createObjectURL.mock.calls[0]?.[0]).toBeInstanceOf(Blob);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    const third = loadBookFonts();
    expect(third).toBe(first);
    await expect(third).resolves.toEqual(fonts);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(createObjectURL).toHaveBeenCalledTimes(4);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it('does not cache a rejection: the next call retries the fetch', async () => {
    let failing = true;
    const requested: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      requested.push(String(input));
      if (failing) throw new Error('offline');
      return okResponse();
    });
    vi.stubGlobal('fetch', fetchMock);
    const { loadBookFonts } = await import('./book-fonts');

    await expect(loadBookFonts()).rejects.toThrow('offline');
    expect(createObjectURL).not.toHaveBeenCalled();

    failing = false;
    const fonts = await loadBookFonts();
    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(requested).toHaveLength(8);
    expect(new Set(requested).size).toBe(4);
    expect(createObjectURL).toHaveBeenCalledTimes(4);
    for (const url of Object.values(fonts)) {
      expect(url.startsWith('blob:')).toBe(true);
    }

    // The successful attempt is memoized again.
    await expect(loadBookFonts()).resolves.toEqual(fonts);
    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(createObjectURL).toHaveBeenCalledTimes(4);
  });

  it('rejects on an HTTP error response and retries on the next call', async () => {
    let failing = true;
    const requested: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      requested.push(String(input));
      return failing ? errorResponse(404) : okResponse();
    });
    vi.stubGlobal('fetch', fetchMock);
    const { loadBookFonts } = await import('./book-fonts');

    await expect(loadBookFonts()).rejects.toThrow(/404/);
    expect(createObjectURL).not.toHaveBeenCalled();

    failing = false;
    const fonts = await loadBookFonts();
    expect(requested).toHaveLength(8);
    expect(Object.values(fonts)).toHaveLength(4);
    expect(createObjectURL).toHaveBeenCalledTimes(4);
  });

  it('warms up the parent document fonts for both families before resolving', async () => {
    let resolveLoad: ((faces: FontFace[]) => void) | undefined;
    const pendingLoad = new Promise<FontFace[]>((resolve) => {
      resolveLoad = resolve;
    });
    const load = vi.fn(() => pendingLoad);
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { load } as unknown as FontFaceSet,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => okResponse()),
    );
    const { loadBookFonts } = await import('./book-fonts');

    let settled = false;
    const promise = loadBookFonts().then((fonts) => {
      settled = true;
      return fonts;
    });

    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(load).toHaveBeenNthCalledWith(1, '16px "Literata Variable"', '0');
    expect(load).toHaveBeenNthCalledWith(2, '16px "Plus Jakarta Sans Variable"', '0');
    expect(settled).toBe(false);

    resolveLoad?.([]);
    const fonts = await promise;
    expect(settled).toBe(true);
    expect(Object.values(fonts)).toHaveLength(4);
    expect(createObjectURL).toHaveBeenCalledTimes(4);
  });

  it('resolves when document.fonts is absent (jsdom)', async () => {
    Object.defineProperty(document, 'fonts', { configurable: true, value: undefined });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => okResponse()),
    );
    const { loadBookFonts } = await import('./book-fonts');

    const fonts = await loadBookFonts();
    expect(Object.values(fonts)).toHaveLength(4);
    expect(createObjectURL).toHaveBeenCalledTimes(4);
  });

  it('still resolves when parent font loading rejects or throws', async () => {
    const load = vi.fn(() => Promise.reject(new Error('font load failed')));
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { load } as unknown as FontFaceSet,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => okResponse()),
    );
    const { loadBookFonts } = await import('./book-fonts');

    const fonts = await loadBookFonts();
    expect(load).toHaveBeenCalledTimes(2);
    expect(Object.values(fonts)).toHaveLength(4);

    // A synchronous throw from `load` is ignored too.
    const throwingLoad = vi.fn(() => {
      throw new Error('sync font failure');
    });
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { load: throwingLoad } as unknown as FontFaceSet,
    });
    vi.resetModules();
    const retried = await import('./book-fonts');
    const retriedFonts = await retried.loadBookFonts();
    expect(throwingLoad).toHaveBeenCalledTimes(2);
    expect(Object.values(retriedFonts)).toHaveLength(4);
  });
});

describe('measureChWidthPx', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('falls back to 0.55 × font px when measurement is unavailable (jsdom)', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    expect(measureChWidthPx('serif', 100)).toBeCloseTo(8.8, 5);
    expect(measureChWidthPx('sans', 100)).toBeCloseTo(8.8, 5);
    expect(measureChWidthPx('serif', 200)).toBeCloseTo(17.6, 5);
    expect(measureChWidthPx('serif', 50)).toBeCloseTo(4.4, 5);
  });

  it('falls back when the canvas reports a zero width or is unusable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      font: '',
      measureText: () => ({ width: 0 }) as TextMetrics,
    } as unknown as CanvasRenderingContext2D);
    expect(measureChWidthPx('serif', 100)).toBeCloseTo(8.8, 5);

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('canvas unavailable');
    });
    expect(measureChWidthPx('sans', 150)).toBeCloseTo(13.2, 5);
  });

  it('measures "0" with the app font family at 16px × fontSize/100', () => {
    const context = {
      font: '',
      measureText: vi.fn((text: string) => {
        const fontPx = Number.parseFloat(context.font);
        return { width: text === '0' ? fontPx * 0.5 : 0 } as TextMetrics;
      }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );

    expect(measureChWidthPx('serif', 100)).toBeCloseTo(8, 5);
    expect(context.font).toBe('16px "Literata Variable"');
    expect(context.measureText).toHaveBeenLastCalledWith('0');

    expect(measureChWidthPx('sans', 150)).toBeCloseTo(12, 5);
    expect(context.font).toBe('24px "Plus Jakarta Sans Variable"');
  });

  it('returns a positive number that scales with the font size', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('canvas unavailable');
    });

    for (const font of ['serif', 'sans'] as const) {
      const sizes = [50, 100, 150, 200, 300];
      const widths = sizes.map((size) => measureChWidthPx(font, size));
      for (const width of widths) {
        expect(width).toBeGreaterThan(0);
      }
      for (let i = 1; i < widths.length; i += 1) {
        expect(widths[i]!).toBeGreaterThan(widths[i - 1]!);
      }
    }

    // Non-finite or non-positive sizes still return a positive width.
    expect(measureChWidthPx('serif', Number.NaN)).toBeGreaterThan(0);
    expect(measureChWidthPx('serif', 0)).toBeGreaterThan(0);
  });
});

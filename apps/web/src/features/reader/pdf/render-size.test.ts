import { describe, expect, it } from 'vitest';
import { canvasSize, MAX_CANVAS_PIXELS } from './render-size';

describe('canvasSize', () => {
  it('uses the device pixel ratio when below the cap', () => {
    expect(canvasSize({ width: 600, height: 800 }, 1.5)).toEqual({
      width: 900,
      height: 1200,
      dpr: 1.5,
    });
  });

  it('caps the device pixel ratio at 2', () => {
    expect(canvasSize({ width: 600, height: 800 }, 3)).toEqual({
      width: 1200,
      height: 1600,
      dpr: 2,
    });
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('falls back to 1 for dpr %s', (dpr) => {
    expect(canvasSize({ width: 600, height: 800 }, dpr)).toEqual({
      width: 600,
      height: 800,
      dpr: 1,
    });
  });

  it('floors fractional sizes and never returns less than 1 pixel', () => {
    expect(canvasSize({ width: 612.7, height: 792.9 }, 1)).toMatchObject({
      width: 612,
      height: 792,
    });
    expect(canvasSize({ width: 0.2, height: 0 }, 1)).toMatchObject({ width: 1, height: 1 });
  });

  it('reduces dpr so a large page stays within the pixel cap', () => {
    const size = canvasSize({ width: 3000, height: 3000 }, 2);
    expect(size.dpr).toBeLessThan(2);
    expect(size.width * size.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
  });

  it('keeps dpr 2 when it lands exactly on the cap', () => {
    const size = canvasSize({ width: 2048, height: 2048 }, 2);
    expect(size).toEqual({ width: 4096, height: 4096, dpr: 2 });
    expect(size.width * size.height).toBe(MAX_CANVAS_PIXELS);
  });

  it('drops dpr below 1 for huge pages and still respects the cap', () => {
    const size = canvasSize({ width: 20000, height: 20000 }, 2);
    expect(size.dpr).toBeLessThan(1);
    expect(size.width * size.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(size.width).toBeGreaterThan(4000);
  });

  it('respects the cap for awkward aspect ratios', () => {
    for (const [width, height] of [
      [20000, 3],
      [3, 6_000_000],
      [12345.67, 8910.11],
      [5000.5, 5000.5],
    ] as const) {
      const size = canvasSize({ width, height }, 2);
      expect(size.width * size.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
      expect(size.width).toBeGreaterThanOrEqual(1);
      expect(size.height).toBeGreaterThanOrEqual(1);
    }
  });
});

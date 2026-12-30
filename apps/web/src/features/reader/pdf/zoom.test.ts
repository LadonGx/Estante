import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ZOOM,
  fittedPageWidth,
  FIT_WIDTH_MAX_PX,
  MAX_ZOOM,
  MIN_ZOOM,
  PAGE_SIDE_PADDING_PX,
  ZOOM_STEPS,
  zoomIn,
  zoomOut,
  zoomScale,
} from './zoom';

describe('PDF zoom constants', () => {
  it('exposes the steps, the opening zoom, the fit-width cap and the side padding', () => {
    expect(ZOOM_STEPS).toEqual([50, 75, 100, 125, 150, 175, 200, 250, 300]);
    expect([MIN_ZOOM, DEFAULT_ZOOM, MAX_ZOOM]).toEqual([50, 100, 300]);
    expect(FIT_WIDTH_MAX_PX).toBe(960);
    expect(PAGE_SIDE_PADDING_PX).toBe(24);
  });
});

describe('zoomScale', () => {
  it('100 % on a narrow phone (375 px): the area minus 24 px padding on each side', () => {
    expect(zoomScale(100, 612, 375)).toBeCloseTo((375 - 48) / 612, 12);
  });

  it('100 % on a desktop (1440 px): capped at 960 px', () => {
    expect(zoomScale(100, 612, 1440)).toBeCloseTo(960 / 612, 12);
  });

  it('is uncapped until the area - 48 reaches 960 px (1008 px)', () => {
    expect(zoomScale(100, 612, 1000)).toBeCloseTo(952 / 612, 12);
    expect(zoomScale(100, 612, 1008)).toBeCloseTo(960 / 612, 12);
    expect(zoomScale(100, 612, 1200)).toBeCloseTo(960 / 612, 12);
  });

  it.each(ZOOM_STEPS)('%i %% is that percent of the fitted width, on any page', (percent) => {
    for (const width of [612, 792, 306]) {
      for (const area of [390, 800, 1440]) {
        expect(width * zoomScale(percent, width, area)).toBeCloseTo(
          (fittedPageWidth(area) * percent) / 100,
          9,
        );
      }
    }
  });

  it('never returns a scale ≤ 0: the fitted width is floored at 1 px', () => {
    for (const area of [10, 48, 0, -500]) {
      expect(zoomScale(100, 612, area)).toBeCloseTo(1 / 612, 12);
    }
  });

  it('guards non-finite and non-positive inputs', () => {
    for (const width of [0, -612, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(zoomScale(100, width, 800)).toBe(1);
    }
    for (const area of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const scale = zoomScale(100, 612, area);
      expect(Number.isFinite(scale)).toBe(true);
      expect(scale).toBeGreaterThan(0);
    }
    for (const percent of [Number.NaN, 0, -50]) {
      expect(zoomScale(percent, 612, 800)).toBeCloseTo(zoomScale(100, 612, 800), 12);
    }
  });
});

describe('zoomIn', () => {
  it.each([
    [50, 75],
    [75, 100],
    [100, 125],
    [125, 150],
    [150, 175],
    [175, 200],
    [200, 250],
    [250, 300],
    [300, 300],
  ] as const)('from %i %% goes to %i %%', (from, to) => {
    expect(zoomIn(from)).toBe(to);
  });
});

describe('zoomOut', () => {
  it.each([
    [300, 250],
    [250, 200],
    [200, 175],
    [175, 150],
    [150, 125],
    [125, 100],
    [100, 75],
    [75, 50],
    [50, 50],
  ] as const)('from %i %% goes to %i %%', (from, to) => {
    expect(zoomOut(from)).toBe(to);
  });
});

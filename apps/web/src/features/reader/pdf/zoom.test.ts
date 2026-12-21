import { PixelsPerInch } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import {
  effectivePercent,
  FIT_WIDTH,
  FIT_WIDTH_MAX_PX,
  PAGE_SIDE_PADDING_PX,
  ZOOM_STEPS,
  zoomIn,
  zoomOut,
  zoomScale,
  type PdfZoom,
} from './zoom';

/** PDF.js `PDF_TO_CSS_UNITS`: 1 PDF point (1/72 in) in CSS px (1/96 in). */
const UNITS = 96 / 72;

describe('PDF zoom constants', () => {
  it('exposes the manual steps, the fit-width cap and the side padding', () => {
    expect(ZOOM_STEPS).toEqual([50, 75, 100, 125, 150, 175, 200, 250, 300]);
    expect(FIT_WIDTH_MAX_PX).toBe(960);
    expect(PAGE_SIDE_PADDING_PX).toBe(24);
    expect(FIT_WIDTH).toEqual({ mode: 'fit-width' });
  });

  it('uses PDF.js CSS units: 100 % is 96 / 72', () => {
    expect(PixelsPerInch.PDF_TO_CSS_UNITS).toBe(UNITS);
  });
});

describe('zoomScale', () => {
  it.each(ZOOM_STEPS)('percent %i → percent / 100 × 96 / 72', (percent) => {
    expect(zoomScale({ mode: 'percent', percent }, 612, 1200)).toBeCloseTo(
      (percent / 100) * UNITS,
      12,
    );
  });

  it('fit-width on a narrow phone (375 px): viewport minus 24 px padding on each side', () => {
    expect(zoomScale(FIT_WIDTH, 612, 375)).toBeCloseTo((375 - 48) / 612, 12);
  });

  it('fit-width on a desktop (1440 px): capped at 960 px', () => {
    expect(zoomScale(FIT_WIDTH, 612, 1440)).toBeCloseTo(960 / 612, 12);
  });

  it('fit-width is uncapped until viewport - 48 reaches 960 px (1008 px)', () => {
    expect(zoomScale(FIT_WIDTH, 612, 1000)).toBeCloseTo(952 / 612, 12);
    expect(zoomScale(FIT_WIDTH, 612, 1008)).toBeCloseTo(960 / 612, 12);
    expect(zoomScale(FIT_WIDTH, 612, 1200)).toBeCloseTo(960 / 612, 12);
  });

  it('fit-width gives each page its own scale so mixed widths show the same width', () => {
    const widths = [612, 792, 306];
    const viewportWidth = 800;
    const shownWidths = widths.map((width) => width * zoomScale(FIT_WIDTH, width, viewportWidth));
    for (const shown of shownWidths) {
      expect(shown).toBeCloseTo(viewportWidth - 2 * PAGE_SIDE_PADDING_PX, 9);
    }
  });

  it('fit-width on a desktop caps mixed widths at the same 960 px', () => {
    for (const width of [612, 792, 306]) {
      expect(width * zoomScale(FIT_WIDTH, width, 1440)).toBeCloseTo(FIT_WIDTH_MAX_PX, 9);
    }
  });

  it('fit-width never returns a scale ≤ 0: the target width is floored at 1 px', () => {
    expect(zoomScale(FIT_WIDTH, 612, 10)).toBeCloseTo(1 / 612, 12);
    expect(zoomScale(FIT_WIDTH, 612, 48)).toBeCloseTo(1 / 612, 12);
    expect(zoomScale(FIT_WIDTH, 612, 0)).toBeCloseTo(1 / 612, 12);
    expect(zoomScale(FIT_WIDTH, 612, -500)).toBeCloseTo(1 / 612, 12);
  });

  it('guards non-finite and non-positive inputs', () => {
    expect(zoomScale(FIT_WIDTH, 0, 800)).toBe(1);
    expect(zoomScale(FIT_WIDTH, -612, 800)).toBe(1);
    expect(zoomScale(FIT_WIDTH, Number.NaN, 800)).toBe(1);
    expect(zoomScale(FIT_WIDTH, Number.POSITIVE_INFINITY, 800)).toBe(1);

    for (const viewportWidth of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const scale = zoomScale(FIT_WIDTH, 612, viewportWidth);
      expect(Number.isFinite(scale)).toBe(true);
      expect(scale).toBeGreaterThan(0);
    }

    const nanPercent = { mode: 'percent', percent: Number.NaN } as unknown as PdfZoom;
    const zeroPercent = { mode: 'percent', percent: 0 } as unknown as PdfZoom;
    expect(zoomScale(nanPercent, 612, 800)).toBeCloseTo(UNITS, 12);
    expect(zoomScale(zeroPercent, 612, 800)).toBeCloseTo(UNITS, 12);
  });
});

describe('effectivePercent', () => {
  it.each(ZOOM_STEPS)('round-trips the %i %% step through zoomScale', (percent) => {
    const scale = zoomScale({ mode: 'percent', percent }, 612, 1200);
    expect(effectivePercent(scale)).toBe(percent);
  });

  it('rounds to the nearest whole percent', () => {
    expect(effectivePercent(UNITS)).toBe(100);
    expect(effectivePercent((0.87 * 96) / 72)).toBe(87);
    expect(effectivePercent((0.875 * 96) / 72)).toBe(88);
    expect(effectivePercent((0.5 * 96) / 72)).toBe(50);
    expect(effectivePercent((3 * 96) / 72)).toBe(300);
  });

  it('reads the effective percent of a fit-width scale', () => {
    // A 612-unit (816 CSS px at 100 %) page shown 710 px wide: 710 / 816 = 87.0 %.
    const scale = zoomScale(FIT_WIDTH, 612, 710 + 2 * PAGE_SIDE_PADDING_PX);
    expect(effectivePercent(scale)).toBe(87);
  });

  it('returns 0 for invalid scales', () => {
    expect(effectivePercent(0)).toBe(0);
    expect(effectivePercent(-1)).toBe(0);
    expect(effectivePercent(Number.NaN)).toBe(0);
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
  ] as const)('from %i %% goes to the next step %i %%', (from, to) => {
    expect(zoomIn({ mode: 'percent', percent: from }, from)).toEqual({
      mode: 'percent',
      percent: to,
    });
  });

  it('stays at 300 % at or above 300 %', () => {
    expect(zoomIn({ mode: 'percent', percent: 300 }, 300)).toEqual({
      mode: 'percent',
      percent: 300,
    });
    expect(zoomIn({ mode: 'percent', percent: 300 }, 305)).toEqual({
      mode: 'percent',
      percent: 300,
    });
  });

  it('from fit-width: the first step strictly above the effective percent', () => {
    expect(zoomIn(FIT_WIDTH, 87)).toEqual({ mode: 'percent', percent: 100 });
    expect(zoomIn(FIT_WIDTH, 65)).toEqual({ mode: 'percent', percent: 75 });
    expect(zoomIn(FIT_WIDTH, 0)).toEqual({ mode: 'percent', percent: 50 });
  });

  it('a value equal to a step goes to the next one above', () => {
    expect(zoomIn(FIT_WIDTH, 100)).toEqual({ mode: 'percent', percent: 125 });
    expect(zoomIn(FIT_WIDTH, 75)).toEqual({ mode: 'percent', percent: 100 });
    expect(zoomIn(FIT_WIDTH, 50)).toEqual({ mode: 'percent', percent: 75 });
  });

  it('uses the effective percent, whatever `current` says', () => {
    expect(zoomIn({ mode: 'percent', percent: 50 }, 87)).toEqual(zoomIn(FIT_WIDTH, 87));
    expect(zoomIn({ mode: 'percent', percent: 300 }, 60)).toEqual({
      mode: 'percent',
      percent: 75,
    });
  });

  it('treats a non-finite effective percent as 0 %', () => {
    expect(zoomIn(FIT_WIDTH, Number.NaN)).toEqual({ mode: 'percent', percent: 50 });
  });

  it('fit-width at 87 %: in → 100 %, out → 75 %, both measured on a page', () => {
    const viewportWidth = 710 + 2 * PAGE_SIDE_PADDING_PX;
    const fitPercent = effectivePercent(zoomScale(FIT_WIDTH, 612, viewportWidth));
    expect(fitPercent).toBe(87);

    const zoomedIn = zoomIn(FIT_WIDTH, fitPercent);
    const zoomedOut = zoomOut(FIT_WIDTH, fitPercent);
    expect(zoomedIn).toEqual({ mode: 'percent', percent: 100 });
    expect(zoomedOut).toEqual({ mode: 'percent', percent: 75 });
    expect(effectivePercent(zoomScale(zoomedIn, 612, viewportWidth))).toBe(100);
    expect(effectivePercent(zoomScale(zoomedOut, 612, viewportWidth))).toBe(75);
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
  ] as const)('from %i %% goes to the next step %i %%', (from, to) => {
    expect(zoomOut({ mode: 'percent', percent: from }, from)).toEqual({
      mode: 'percent',
      percent: to,
    });
  });

  it('stays at 50 % at or below 50 %', () => {
    expect(zoomOut({ mode: 'percent', percent: 50 }, 50)).toEqual({
      mode: 'percent',
      percent: 50,
    });
    expect(zoomOut({ mode: 'percent', percent: 50 }, 40)).toEqual({
      mode: 'percent',
      percent: 50,
    });
    expect(zoomOut(FIT_WIDTH, 0)).toEqual({ mode: 'percent', percent: 50 });
  });

  it('from fit-width: the first step strictly below the effective percent', () => {
    expect(zoomOut(FIT_WIDTH, 87)).toEqual({ mode: 'percent', percent: 75 });
    expect(zoomOut(FIT_WIDTH, 65)).toEqual({ mode: 'percent', percent: 50 });
    expect(zoomOut(FIT_WIDTH, 300)).toEqual({ mode: 'percent', percent: 250 });
  });

  it('a value equal to a step goes to the next one below', () => {
    expect(zoomOut(FIT_WIDTH, 100)).toEqual({ mode: 'percent', percent: 75 });
    expect(zoomOut(FIT_WIDTH, 125)).toEqual({ mode: 'percent', percent: 100 });
    expect(zoomOut(FIT_WIDTH, 50)).toEqual({ mode: 'percent', percent: 50 });
  });

  it('uses the effective percent, whatever `current` says', () => {
    expect(zoomOut({ mode: 'percent', percent: 300 }, 87)).toEqual(zoomOut(FIT_WIDTH, 87));
    expect(zoomOut({ mode: 'percent', percent: 50 }, 250)).toEqual({
      mode: 'percent',
      percent: 200,
    });
  });

  it('treats a non-finite effective percent as 0 %', () => {
    expect(zoomOut(FIT_WIDTH, Number.NaN)).toEqual({ mode: 'percent', percent: 50 });
  });
});

import { describe, expect, it } from 'vitest';
import {
  SPREAD_GAP_PX,
  croppedSize,
  estimatedStripPageHeight,
  isWidePage,
  pageBox,
  pagedPageSize,
  stripBaseWidth,
  stripColumnWidth,
  stripPageSize,
  type CropRect,
  type StripSizing,
} from './page-size';

const crop: CropRect = { left: 0.1, top: 0.05, right: 0.1, bottom: 0.15 };
const box = { width: 1000, height: 800 };
const small = { width: 400, height: 600 };
const big = { width: 2000, height: 3000 };

describe('croppedSize', () => {
  it('keeps the natural size without a crop', () => {
    expect(croppedSize(small, null)).toEqual(small);
  });

  it('removes the fractions from each side', () => {
    const cropped = croppedSize({ width: 1000, height: 2000 }, crop);
    expect(cropped.width).toBeCloseTo(800);
    expect(cropped.height).toBeCloseTo(1600);
  });

  it('never removes more than a quarter of a side', () => {
    const wild = { left: 0.9, top: -1, right: Number.NaN, bottom: 0 };
    expect(croppedSize({ width: 1000, height: 1000 }, wild)).toEqual({ width: 750, height: 1000 });
  });
});

describe('isWidePage', () => {
  it('is true only when wider than tall', () => {
    expect(isWidePage({ width: 2, height: 1 })).toBe(true);
    expect(isWidePage({ width: 1, height: 1 })).toBe(false);
    expect(isWidePage(small)).toBe(false);
  });
});

describe('pageBox', () => {
  it('is the whole area, or half of it minus the gap', () => {
    expect(pageBox(box, false)).toEqual(box);
    const half = pageBox(box, true);
    expect(half).toEqual({ width: 498, height: 800 });
    expect(half.width * 2 + SPREAD_GAP_PX).toBe(box.width);
  });

  it('is never negative', () => {
    expect(pageBox({ width: 0, height: 0 }, true)).toEqual({ width: 0, height: 0 });
  });
});

describe('pagedPageSize', () => {
  const size = (input: Partial<Parameters<typeof pagedPageSize>[0]>) =>
    pagedPageSize({
      natural: big,
      crop: null,
      box,
      fit: 'screen',
      stretch: false,
      zoom: 1,
      ...input,
    });

  it('contains the page in the box with screen', () => {
    const contained = size({});
    expect(contained.height).toBeCloseTo(800);
    expect(contained.width).toBeCloseTo(533.33, 1);
    expect(size({ natural: { width: 3000, height: 1000 } }).width).toBeCloseTo(1000);
  });

  it('takes the width of the box with width', () => {
    expect(size({ fit: 'width' })).toEqual({ width: 1000, height: 1500 });
  });

  it('is one image pixel per CSS pixel with original', () => {
    expect(size({ fit: 'original' })).toEqual(big);
    expect(size({ fit: 'original', natural: small, stretch: true })).toEqual(small);
  });

  it('does not enlarge a small image unless it may stretch', () => {
    expect(size({ natural: small })).toEqual(small);
    expect(size({ natural: small, fit: 'width' })).toEqual(small);
    expect(size({ natural: small, fit: 'width', stretch: true })).toEqual({
      width: 1000,
      height: 1500,
    });
    expect(size({ natural: small, stretch: true }).height).toBeCloseTo(800);
  });

  it('multiplies by the zoom, also without stretching', () => {
    expect(size({ natural: small, zoom: 2 })).toEqual({ width: 800, height: 1200 });
    expect(size({ fit: 'width', zoom: 1.5 })).toEqual({ width: 1500, height: 2250 });
  });

  it('sizes the cropped page', () => {
    const cropped = size({ natural: { width: 500, height: 1000 }, crop, fit: 'original' });
    expect(cropped.width).toBeCloseTo(400);
    expect(cropped.height).toBeCloseTo(800);
  });

  it('answers zeros, never NaN or Infinity, without a size', () => {
    const empty = { width: 0, height: 0 };
    expect(size({ natural: empty })).toEqual(empty);
    expect(size({ natural: { width: Number.NaN, height: 10 } })).toEqual(empty);
    expect(size({ box: empty })).toEqual(empty);
    expect(size({ box: empty, fit: 'width' })).toEqual(empty);
  });
});

describe('long strip sizes', () => {
  const sizing = (input: Partial<StripSizing> = {}): StripSizing => ({
    stageWidth: 1440,
    fit: 'screen',
    stripWidth: null,
    stretch: false,
    zoom: 1,
    ...input,
  });

  it('has the automatic width of today', () => {
    expect(stripBaseWidth(sizing())).toBe(900);
    expect(stripBaseWidth(sizing({ fit: 'width' }))).toBe(1440);
    expect(stripBaseWidth(sizing({ stageWidth: 390 }))).toBe(390);
  });

  it('takes the chosen width as a share of the stage', () => {
    expect(stripBaseWidth(sizing({ stripWidth: 50 }))).toBe(720);
    expect(stripBaseWidth(sizing({ stripWidth: 100, fit: 'width' }))).toBe(1440);
  });

  it('ignores the chosen width with original', () => {
    expect(stripBaseWidth(sizing({ fit: 'original', stripWidth: 20 }))).toBe(900);
  });

  it('zooms the column, not its base', () => {
    expect(stripBaseWidth(sizing({ zoom: 2 }))).toBe(900);
    expect(stripColumnWidth(sizing({ zoom: 2 }))).toBe(1800);
  });

  it('keeps a small image at its natural size with the automatic width', () => {
    expect(stripPageSize(small, null, sizing())).toEqual(small);
    expect(stripPageSize(small, null, sizing({ zoom: 2 }))).toEqual({ width: 800, height: 1200 });
  });

  it('fills the column with a small image when it may stretch or a width was chosen', () => {
    expect(stripPageSize(small, null, sizing({ stretch: true }))).toEqual({
      width: 900,
      height: 1350,
    });
    expect(stripPageSize(small, null, sizing({ stripWidth: 50, zoom: 2 }))).toEqual({
      width: 1440,
      height: 2160,
    });
  });

  it('keeps the natural width with original', () => {
    const original = sizing({ fit: 'original', stretch: true, stripWidth: 10 });
    expect(stripPageSize(big, null, original)).toEqual(big);
    expect(stripPageSize(small, null, { ...original, zoom: 1.5 })).toEqual({
      width: 600,
      height: 900,
    });
  });

  it('sizes the cropped page', () => {
    expect(stripPageSize({ width: 500, height: 1000 }, crop, sizing())).toEqual({
      width: 400,
      height: 800,
    });
  });

  it('gives whole heights of at least 1 px', () => {
    expect(stripPageSize({ width: 7, height: 10 }, null, sizing({ stretch: true })).height).toBe(
      1286,
    );
    expect(stripPageSize({ width: 5000, height: 1 }, null, sizing()).height).toBe(1);
  });

  it('estimates an unseen page as 7/5 of the column', () => {
    expect(estimatedStripPageHeight(sizing())).toBe(1260);
    expect(estimatedStripPageHeight(sizing({ zoom: 2 }))).toBe(2520);
  });

  it('never gives NaN or Infinity without a size', () => {
    const blank = sizing({ stageWidth: Number.NaN, zoom: Number.NaN });
    for (const natural of [
      { width: 0, height: 0 },
      { width: Number.NaN, height: 100 },
    ]) {
      const page = stripPageSize(natural, null, blank);
      expect(Number.isFinite(page.width) && page.width > 0).toBe(true);
      expect(Number.isFinite(page.height) && page.height > 0).toBe(true);
    }
    expect(Number.isFinite(stripColumnWidth(sizing({ stageWidth: 0, stripWidth: 40 })))).toBe(true);
  });
});

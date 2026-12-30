import { describe, expect, it } from 'vitest';
import { detectCrop } from './crop-detect';
import type { CropRect } from './page-size';

type Rgb = [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const INK: Rgb = [40, 30, 50];

interface Margins {
  left?: number;
  top?: number;
  right?: number;
  bottom?: number;
}

/** A page of a reduced copy: flat `margin` color, then painted rectangles. */
function page(width: number, height: number, margin: Rgb = WHITE) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const set = (x: number, y: number, [r, g, b]: Rgb): void => {
    pixels.set([r, g, b, 255], (y * width + x) * 4);
  };
  const fill = (x0: number, y0: number, x1: number, y1: number, color: Rgb): void => {
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) set(x, y, color);
  };
  fill(0, 0, width, height, margin);
  return {
    pixels,
    set,
    fill,
    /** Art: everything inside the margins, given in pixels. */
    art({ left = 0, top = 0, right = 0, bottom = 0 }: Margins, color: Rgb = INK): void {
      fill(left, top, width - right, height - bottom, color);
    },
    crop: () => detectCrop(pixels, width, height),
  };
}

function expectCrop(crop: CropRect | null, expected: Margins): void {
  expect(crop).not.toBeNull();
  for (const side of ['left', 'top', 'right', 'bottom'] as const) {
    expect(crop![side], side).toBeCloseTo(expected[side] ?? 0, 3);
  }
}

/** Deterministic noise, so a failure can be repeated. */
function noise(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

describe('detectCrop', () => {
  // 200 × 300: a margin of 20 px is 10% of the width and 6.67% of the height; 1% is kept.
  it.each([
    ['white', WHITE, INK],
    ['black', BLACK, [220, 220, 220] as Rgb],
    ['gray', [128, 128, 128] as Rgb, INK],
    ['colored', [20, 90, 200] as Rgb, [250, 220, 40] as Rgb],
  ])('cuts a %s margin, each side its own width', (_name, margin, art) => {
    const picture = page(200, 300, margin);
    picture.art({ left: 20, top: 30, right: 12, bottom: 45 }, art);
    expectCrop(picture.crop(), {
      left: 20 / 200 - 0.01,
      top: 30 / 300 - 0.01,
      right: 12 / 200 - 0.01,
      bottom: 45 / 300 - 0.01,
    });
  });

  it('accepts a different margin color on each side', () => {
    const picture = page(200, 300);
    picture.fill(0, 0, 20, 300, BLACK);
    picture.fill(20, 0, 200, 30, [200, 30, 30]);
    picture.fill(20, 30, 180, 270, [60, 160, 90]);
    expectCrop(picture.crop(), {
      left: 20 / 200 - 0.01,
      top: 30 / 300 - 0.01,
      right: 20 / 200 - 0.01,
      bottom: 30 / 300 - 0.01,
    });
  });

  it('does not cut dark art that can hardly be told from a black margin', () => {
    const picture = page(200, 300, BLACK);
    picture.art({ left: 20, top: 30, right: 20, bottom: 30 }, INK);
    expect(picture.crop()).toBeNull();
  });

  it('keeps the crop through the noise of a scan and a few specks', () => {
    const picture = page(200, 300, [244, 240, 230]);
    picture.art({ left: 20, top: 30, right: 20, bottom: 30 });
    const random = noise(7);
    for (let at = 0; at < picture.pixels.length; at += 4) {
      const grain = Math.round((random() - 0.5) * 20);
      for (let channel = 0; channel < 3; channel += 1) picture.pixels[at + channel]! += grain;
    }
    picture.set(5, 100, BLACK);
    picture.set(6, 101, BLACK);
    picture.set(100, 8, BLACK);
    picture.set(190, 200, BLACK);
    expectCrop(picture.crop(), {
      left: 20 / 200 - 0.01,
      top: 30 / 300 - 0.01,
      right: 20 / 200 - 0.01,
      bottom: 30 / 300 - 0.01,
    });
  });

  it('stops at the soft edge of a scan, without reaching into the art', () => {
    const picture = page(200, 300);
    picture.art({ left: 20, top: 30, right: 20, bottom: 30 });
    // Two lines of half tone around the art.
    picture.fill(18, 30, 20, 270, [170, 170, 170]);
    const crop = picture.crop()!;
    expect(crop.left).toBeCloseTo(18 / 200 - 0.01, 3);
    expect(crop.right).toBeCloseTo(20 / 200 - 0.01, 3);
  });

  it('decides the same when one reduced row or column moves by a pixel', () => {
    const measure = (left: number): number => {
      const picture = page(266, 400);
      picture.art({ left, top: 40, right: 26, bottom: 40 });
      return picture.crop()!.left;
    };
    expect(Math.abs(measure(27) - measure(26))).toBeLessThanOrEqual(1 / 266 + 1e-9);
  });

  it('gives nothing when there is no margin', () => {
    const picture = page(200, 300);
    picture.art({});
    expect(picture.crop()).toBeNull();
  });

  it.each([
    ['white', WHITE],
    ['black', BLACK],
  ])('gives nothing for a page all %s', (_name, color) => {
    expect(page(200, 300, color).crop()).toBeNull();
  });

  it('leaves alone only the side where the art reaches the edge', () => {
    const picture = page(200, 300);
    picture.art({ left: 20, top: 30, bottom: 30 });
    expectCrop(picture.crop(), {
      left: 20 / 200 - 0.01,
      top: 30 / 300 - 0.01,
      bottom: 30 / 300 - 0.01,
    });
  });

  it('does not cut a side whose margin would pass 25%', () => {
    const picture = page(200, 300);
    picture.art({ left: 70, top: 30, right: 20, bottom: 30 });
    expectCrop(picture.crop(), {
      top: 30 / 300 - 0.01,
      right: 20 / 200 - 0.01,
      bottom: 30 / 300 - 0.01,
    });
  });

  it('cuts a margin of just under 26%, which leaves 25% after the safety', () => {
    const picture = page(200, 300);
    picture.art({ left: 50, top: 30, right: 20, bottom: 30 });
    expect(picture.crop()!.left).toBeCloseTo(0.24, 3);
  });

  it('does not cut a side where the art fades into the margin', () => {
    const picture = page(200, 300);
    picture.art({ left: 80, top: 30, right: 20, bottom: 30 });
    // From white to ink along 60 columns.
    for (let x = 20; x < 80; x += 1) {
      const share = (x - 20) / 60;
      const shade = Math.round(255 - share * 215);
      picture.fill(x, 30, x + 1, 270, [shade, shade, shade]);
    }
    const crop = picture.crop()!;
    expect(crop.left).toBe(0);
    expect(crop.right).toBeCloseTo(20 / 200 - 0.01, 3);
  });

  it('ignores a side of less than 1% and gives nothing when all four are', () => {
    const picture = page(200, 300);
    picture.art({ left: 3, top: 5, right: 3, bottom: 5 });
    expect(picture.crop()).toBeNull();
  });

  it('gives nothing for data that is not a picture', () => {
    expect(detectCrop(new Uint8ClampedArray(0), 0, 0)).toBeNull();
    expect(detectCrop(new Uint8ClampedArray(12), 10, 10)).toBeNull();
  });
});

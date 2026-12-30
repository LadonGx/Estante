import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  fractionAt,
  scrollForFraction,
  stepZoom,
  zoomForPinch,
  zoomForWheel,
} from './zoom';

describe('clampZoom', () => {
  it.each([
    [0.5, 1],
    [1.234, 1.23],
    [3.5, 3],
    [Number.NaN, 1],
    [Number.POSITIVE_INFINITY, 3],
    [Number.NEGATIVE_INFINITY, 1],
  ])('clamps %s to %s', (input, expected) => {
    expect(clampZoom(input)).toBe(expected);
  });
});

describe('stepZoom', () => {
  it('walks up and down the stops without float noise', () => {
    const up: number[] = [];
    let zoom = MIN_ZOOM;
    while (zoom < MAX_ZOOM) {
      zoom = stepZoom(zoom, 1);
      up.push(zoom);
    }
    expect(up).toEqual([1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6, 2.8, 3]);

    const down: number[] = [];
    while (zoom > MIN_ZOOM) {
      zoom = stepZoom(zoom, -1);
      down.push(zoom);
    }
    expect(down).toEqual([2.8, 2.6, 2.4, 2.2, 2, 1.8, 1.6, 1.4, 1.2, 1]);
  });

  it('goes to the nearest stop from a value between two', () => {
    expect(stepZoom(1.27, 1)).toBe(1.4);
    expect(stepZoom(1.27, -1)).toBe(1.2);
  });

  it('stays inside the limits', () => {
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });
});

describe('zoomForWheel', () => {
  it('is about 10% a notch, in pixels or in lines', () => {
    expect(zoomForWheel(1, { deltaY: -100, deltaMode: 0 })).toBe(1.11);
    expect(zoomForWheel(2, { deltaY: 100, deltaMode: 0 })).toBe(1.81);
    expect(zoomForWheel(1, { deltaY: -3, deltaMode: 1 })).toBe(1.11);
    expect(zoomForWheel(1, { deltaY: -1, deltaMode: 2 })).toBe(1.11);
  });

  it('follows the small steps of a trackpad', () => {
    expect(zoomForWheel(1, { deltaY: -4, deltaMode: 0 })).toBe(1.04);
    expect(zoomForWheel(1.5, { deltaY: 2, deltaMode: 0 })).toBe(1.47);
  });

  it('never gets stuck on a tiny step', () => {
    expect(zoomForWheel(1, { deltaY: -0.2, deltaMode: 0 })).toBe(1.01);
    expect(zoomForWheel(2, { deltaY: 0.2, deltaMode: 0 })).toBe(1.99);
  });

  it('stays put without movement and at the limits', () => {
    expect(zoomForWheel(1.5, { deltaY: 0, deltaMode: 0 })).toBe(1.5);
    expect(zoomForWheel(MAX_ZOOM, { deltaY: -100, deltaMode: 0 })).toBe(MAX_ZOOM);
    expect(zoomForWheel(MIN_ZOOM, { deltaY: 100, deltaMode: 0 })).toBe(MIN_ZOOM);
  });
});

describe('zoomForPinch', () => {
  it('follows the distance between the fingers', () => {
    expect(zoomForPinch(1, 100, 200)).toBe(2);
    expect(zoomForPinch(2, 200, 150)).toBe(1.5);
    expect(zoomForPinch(2, 100, 500)).toBe(MAX_ZOOM);
    expect(zoomForPinch(2, 100, 0)).toBe(MIN_ZOOM);
  });

  it('keeps the zoom when the fingers started on the same point', () => {
    expect(zoomForPinch(1.5, 0, 80)).toBe(1.5);
  });
});

describe('keeping a point in place', () => {
  it('puts the same part of the page back under the point after it grew', () => {
    // Page starting at 100 in the window, scroll 0: the point is a quarter into it.
    const fraction = fractionAt(300, 100, 800);
    expect(fraction).toBe(0.25);
    const scroll = scrollForFraction({ fraction, point: 300, pageOffset: 100, pageSize: 1600 });
    expect(100 - scroll + fraction * 1600).toBe(300);
  });

  it('never asks for a negative scroll', () => {
    expect(scrollForFraction({ fraction: 0, point: 300, pageOffset: 100, pageSize: 800 })).toBe(0);
  });

  it('answers finite numbers for a page without size', () => {
    expect(fractionAt(300, 100, 0)).toBe(0);
    expect(scrollForFraction({ fraction: Number.NaN, point: 0, pageOffset: 0, pageSize: 0 })).toBe(
      0,
    );
  });
});

// Plain margins around the art, found on the pixels of a reduced copy of a page (spec 18).
import type { CropRect } from './page-size';

/** A channel this far from the margin color is not margin: noise and paper grain stay below it. */
const FAINT_DIFFERENCE = 20;
/** Content this far from the margin color has a clear edge. */
const STRONG_DIFFERENCE = 56;
/** Share of a line that dust may take before the line counts as content. */
const SPECK_SHARE = 0.01;
const MIN_SPECK_PIXELS = 3;
/** Art that stays faint for longer than this share of the page fades into the margin. */
const FADE_SHARE = 0.03;
/** Lines at the edge that give the color of a margin. */
const COLOR_LINES = 3;
/** Kept around the art, and the smallest side worth cutting. */
const SAFETY = 0.01;
const MIN_SIDE = 0.01;
const MAX_SIDE = 0.25;
/** Corners are not looked for further than this from their side. */
const MAX_CORNER = 0.4;

type Side = 'left' | 'top' | 'right' | 'bottom';
type Color = readonly [number, number, number];

const SIDES: readonly Side[] = ['left', 'top', 'right', 'bottom'];
/** The two sides that share a corner with each one: at the start and at the end of its lines. */
const NEIGHBORS: Readonly<Record<Side, readonly [Side, Side]>> = {
  left: ['top', 'bottom'],
  right: ['top', 'bottom'],
  top: ['left', 'right'],
  bottom: ['left', 'right'],
};

interface Picture {
  readonly pixels: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

interface Margin {
  readonly color: Color;
  /** Plain lines from the edge. */
  readonly run: number;
}

function vertical(side: Side): boolean {
  return side === 'left' || side === 'right';
}

/** Lines that can be counted from `side`, and pixels in each. */
function extent({ width, height }: Picture, side: Side): { lines: number; length: number } {
  return vertical(side) ? { lines: width, length: height } : { lines: height, length: width };
}

/** Index in `pixels` of pixel `at` of line `line`, counted from `side` inwards. */
function offsetOf({ width, height }: Picture, side: Side, line: number, at: number): number {
  let x = at;
  let y = at;
  if (side === 'left') x = line;
  else if (side === 'right') x = width - 1 - line;
  else if (side === 'top') y = line;
  else y = height - 1 - line;
  return (y * width + x) * 4;
}

function difference(pixels: Uint8ClampedArray, offset: number, color: Color): number {
  return Math.max(
    Math.abs(pixels[offset]! - color[0]),
    Math.abs(pixels[offset + 1]! - color[1]),
    Math.abs(pixels[offset + 2]! - color[2]),
  );
}

/** Median of each channel of the lines at the edge, from `from` to `to` along them. */
function edgeColor(picture: Picture, side: Side, from: number, to: number): Color {
  const lines = Math.min(COLOR_LINES, extent(picture, side).lines);
  const channels: [number[], number[], number[]] = [[], [], []];
  for (let line = 0; line < lines; line += 1) {
    for (let at = from; at < to; at += 1) {
      const offset = offsetOf(picture, side, line, at);
      channels[0].push(picture.pixels[offset]!);
      channels[1].push(picture.pixels[offset + 1]!);
      channels[2].push(picture.pixels[offset + 2]!);
    }
  }
  const median = (values: number[]): number =>
    values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
  return [median(channels[0]), median(channels[1]), median(channels[2])];
}

/**
 * Counts the plain lines from `side`, looking at pixels `from` to `to` of each. In a corner, the
 * color of the neighbor side that owns it is plain too. A side whose art fades into the margin has
 * no sure edge: its run is 0.
 */
function plainRun(
  picture: Picture,
  side: Side,
  color: Color,
  from: number,
  to: number,
  corners: Readonly<Record<Side, Margin>> | null,
): number {
  const { lines, length } = extent(picture, side);
  const allowed = Math.max(MIN_SPECK_PIXELS, Math.round((to - from) * SPECK_SHARE));
  const fadeLimit = Math.max(2, Math.round(lines * FADE_SHARE));
  const [startSide, endSide] = NEIGHBORS[side];
  const start = corners?.[startSide];
  const end = corners?.[endSide];
  const startRun = Math.min(start?.run ?? 0, Math.floor(length * MAX_CORNER));
  const endRun = Math.min(end?.run ?? 0, Math.floor(length * MAX_CORNER));

  /** Whether too many pixels of the line differ from the margin by more than `limit`. */
  const differs = (line: number, limit: number): boolean => {
    let count = 0;
    for (let at = from; at < to; at += 1) {
      const offset = offsetOf(picture, side, line, at);
      if (difference(picture.pixels, offset, color) <= limit) continue;
      if (at < startRun && difference(picture.pixels, offset, start!.color) <= limit) continue;
      if (at >= length - endRun && difference(picture.pixels, offset, end!.color) <= limit) {
        continue;
      }
      count += 1;
      if (count > allowed) return true;
    }
    return false;
  };

  let run = 0;
  while (run < lines && !differs(run, FAINT_DIFFERENCE)) run += 1;
  let faint = run;
  while (faint < lines && differs(faint, FAINT_DIFFERENCE) && !differs(faint, STRONG_DIFFERENCE)) {
    faint += 1;
    if (faint - run > fadeLimit) return 0;
  }
  return run;
}

/**
 * The crop of a page from its reduced copy (RGBA), or `null` when there is nothing to cut. Each side
 * has its own margin color; a side that is unsure is left as it is.
 */
export function detectCrop(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): CropRect | null {
  if (width < 1 || height < 1 || pixels.length < width * height * 4) return null;
  const picture: Picture = { pixels, width, height };

  const each = (margin: (side: Side) => Margin): Record<Side, Margin> => ({
    left: margin('left'),
    top: margin('top'),
    right: margin('right'),
    bottom: margin('bottom'),
  });

  // First guess from the middle half of each side, where no other margin reaches.
  let margins = each((side) => {
    const { length } = extent(picture, side);
    const from = Math.floor(length / 4);
    const to = Math.max(from + 1, Math.ceil((length * 3) / 4));
    const color = edgeColor(picture, side, from, to);
    return { color, run: plainRun(picture, side, color, from, to, null) };
  });

  // Then the whole length, until no side shrinks: a corner is only as plain as its neighbor.
  for (;;) {
    const previous = margins;
    margins = each((side) => {
      const { color, run } = previous[side];
      const full = plainRun(picture, side, color, 0, extent(picture, side).length, previous);
      return { color, run: Math.min(run, full) };
    });
    if (SIDES.every((side) => margins[side].run === previous[side].run)) break;
  }

  const fraction = (side: Side): number => {
    const cut = margins[side].run / extent(picture, side).lines - SAFETY;
    return cut < MIN_SIDE || cut > MAX_SIDE ? 0 : cut;
  };
  const crop: CropRect = {
    left: fraction('left'),
    top: fraction('top'),
    right: fraction('right'),
    bottom: fraction('bottom'),
  };
  return SIDES.some((side) => crop[side] > 0) ? crop : null;
}

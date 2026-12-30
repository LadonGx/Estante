import type { ReaderSettings } from '@estante/shared';
import {
  FALLBACK_VIEWPORT_WIDTH,
  computeColumnWidth,
  estimateDefaultPageHeight,
} from './long-strip-metrics';

export type Fit = ReaderSettings['visual']['fit'];

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Fraction removed at each side of the original image, 0 to 0.25. */
export interface CropRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export const SPREAD_GAP_PX = 4;

const MAX_CROP = 0.25;
const EMPTY_SIZE: Size = { width: 0, height: 0 };

function positive(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function cropFraction(value: number): number {
  return Math.min(MAX_CROP, positive(value));
}

function zoomFactor(zoom: number): number {
  return positive(zoom) || 1;
}

export function croppedSize(natural: Size, crop: CropRect | null): Size {
  const width = positive(natural.width);
  const height = positive(natural.height);
  if (crop === null) return { width, height };
  return {
    width: width * (1 - cropFraction(crop.left) - cropFraction(crop.right)),
    height: height * (1 - cropFraction(crop.top) - cropFraction(crop.bottom)),
  };
}

/** Asked of the original image, never of the cropped one: cropping does not change the pairs. */
export function isWidePage(natural: Size): boolean {
  return natural.width > natural.height;
}

/** The box of one page: the whole area, or half of it minus the gap. */
export function pageBox(area: Size, half: boolean): Size {
  const width = half ? (area.width - SPREAD_GAP_PX) / 2 : area.width;
  return { width: positive(width), height: positive(area.height) };
}

/** Size of a page in the paged views. All zeros while the page or the box has no size. */
export function pagedPageSize({
  natural,
  crop,
  box,
  fit,
  stretch,
  zoom,
}: {
  natural: Size;
  crop: CropRect | null;
  box: Size;
  fit: Fit;
  stretch: boolean;
  zoom: number;
}): Size {
  const page = croppedSize(natural, crop);
  if (page.width === 0 || page.height === 0) return EMPTY_SIZE;

  let scale = 1;
  if (fit === 'width') scale = positive(box.width) / page.width;
  if (fit === 'screen') {
    scale = Math.min(positive(box.width) / page.width, positive(box.height) / page.height);
  }
  if (!stretch) scale = Math.min(scale, 1);
  scale *= zoomFactor(zoom);

  return { width: page.width * scale, height: page.height * scale };
}

export interface StripSizing {
  stageWidth: number;
  fit: Fit;
  /** % of the stage; `null` = automatic. */
  stripWidth: number | null;
  stretch: boolean;
  zoom: number;
}

/** Width of the column without zoom. `original` ignores the chosen width. */
export function stripBaseWidth({ stageWidth, fit, stripWidth }: StripSizing): number {
  const stage = positive(stageWidth) || FALLBACK_VIEWPORT_WIDTH;
  if (fit !== 'original' && stripWidth !== null) return (stage * stripWidth) / 100;
  return computeColumnWidth(stage, fit === 'width' ? 'width' : 'screen');
}

export function stripColumnWidth(sizing: StripSizing): number {
  return stripBaseWidth(sizing) * zoomFactor(sizing.zoom);
}

/** Height of a page that was not seen yet. */
export function estimatedStripPageHeight(sizing: StripSizing): number {
  return Math.max(1, estimateDefaultPageHeight(stripColumnWidth(sizing)));
}

export function stripPageSize(natural: Size, crop: CropRect | null, sizing: StripSizing): Size {
  const page = croppedSize(natural, crop);
  if (page.width === 0 || page.height === 0) {
    return { width: stripColumnWidth(sizing), height: estimatedStripPageHeight(sizing) };
  }

  const base = stripBaseWidth(sizing);
  let unzoomed = page.width;
  if (sizing.fit !== 'original') {
    const fills = sizing.stripWidth !== null || sizing.stretch;
    unzoomed = fills ? base : Math.min(base, page.width);
  }
  const width = unzoomed * zoomFactor(sizing.zoom);

  return { width, height: Math.max(1, Math.round((width * page.height) / page.width)) };
}

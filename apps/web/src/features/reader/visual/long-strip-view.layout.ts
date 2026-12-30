// The long strip as numbers: the size and place of every page under the options in use.
import { stackPages } from './long-strip-metrics';
import type { PageStack } from './long-strip-metrics';
import { estimatedStripPageHeight, stripColumnWidth, stripPageSize } from './page-size';
import type { CropRect, Size, StripSizing } from './page-size';

/** What is remembered of a page already seen. */
export interface KnownPage {
  readonly natural: Size;
  readonly crop: CropRect | null;
}

export interface StripOptions extends Omit<StripSizing, 'stageWidth'> {
  readonly gap: number;
  readonly cropBorders: boolean;
}

export interface StripLayout extends PageStack {
  /** Width of the visible area. */
  readonly stageWidth: number;
  /** Width of what scrolls sideways; larger than the stage with zoom or a large original page. */
  readonly columnWidth: number;
  readonly estimatedHeight: number;
  /** The crop each page is drawn with; `null` = whole. */
  readonly crops: readonly (CropRect | null)[];
}

export function computeStripLayout(
  total: number,
  known: ReadonlyMap<number, KnownPage>,
  stageWidth: number,
  options: StripOptions,
): StripLayout {
  const sizing: StripSizing = { ...options, stageWidth };
  const estimatedHeight = estimatedStripPageHeight(sizing);
  const baseColumn = stripColumnWidth(sizing);
  const original = options.fit === 'original';

  let columnWidth = baseColumn;
  if (original) {
    // As wide as the widest page seen, at least the stage.
    columnWidth = stageWidth;
    for (const page of known.values()) {
      const crop = options.cropBorders ? page.crop : null;
      columnWidth = Math.max(columnWidth, stripPageSize(page.natural, crop, sizing).width);
    }
  }
  const unknownWidth = Math.min(baseColumn, columnWidth);

  const crops: (CropRect | null)[] = [];
  const stack = stackPages(total, options.gap, (pageIndex) => {
    const page = known.get(pageIndex);
    const crop = page && options.cropBorders ? page.crop : null;
    crops.push(crop);
    return page
      ? stripPageSize(page.natural, crop, sizing)
      : { width: unknownWidth, height: estimatedHeight };
  });

  return { ...stack, stageWidth, columnWidth, estimatedHeight, crops };
}

export function sameCrop(a: CropRect | null, b: CropRect | null): boolean {
  if (a === null || b === null) return a === b;
  return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
}

/** Whether every page has the same size and crop: nothing on the strip moves. */
export function sameSizes(a: StripLayout, b: StripLayout): boolean {
  return (
    a.columnWidth === b.columnWidth &&
    a.gap === b.gap &&
    a.heights.length === b.heights.length &&
    b.heights.every(
      (height, index) =>
        a.heights[index] === height &&
        a.widths[index] === b.widths[index] &&
        sameCrop(a.crops[index] ?? null, b.crops[index] ?? null),
    )
  );
}

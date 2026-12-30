import type { ProgressBarPosition } from '@estante/shared';

/** One segment per page up to this many pages, a continuous bar above. */
export const MAX_SEGMENTED_PAGES = 40;

export function isVerticalBar(position: ProgressBarPosition): boolean {
  return position === 'left' || position === 'right';
}

/** Page 1 at the far end: horizontal bar in a right-to-left work. Never on the sides. */
export function isBarReversed(position: ProgressBarPosition, direction: 'ltr' | 'rtl'): boolean {
  return direction === 'rtl' && (position === 'top' || position === 'bottom');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The page (0-based) under a point. Segmented: the segment that holds the point. Clamped at both
 * ends. A bar without length gives page 0: the caller must not jump from a bar it cannot measure.
 */
export function pageAtOffset(input: {
  offset: number;
  length: number;
  total: number;
  reversed: boolean;
}): number {
  const { offset, length, total, reversed } = input;
  if (!(total > 1) || !(length > 0) || Number.isNaN(offset)) return 0;
  const along = clamp(offset / length, 0, 1);
  const ratio = reversed ? 1 - along : along;
  const page =
    total <= MAX_SEGMENTED_PAGES ? Math.floor(ratio * total) : Math.round(ratio * (total - 1));
  return clamp(page, 0, total - 1);
}

/** Center of the mark of a page, the inverse of `pageAtOffset`: the page at that point is the same. */
export function markCenter(input: {
  pageIndex: number;
  length: number;
  total: number;
  reversed: boolean;
}): number {
  const { pageIndex, total, reversed } = input;
  const length = Math.max(0, input.length);
  if (!(total > 1)) return length / 2;
  const page = clamp(pageIndex || 0, 0, total - 1);
  const ratio = total <= MAX_SEGMENTED_PAGES ? (page + 0.5) / total : page / (total - 1);
  return (reversed ? 1 - ratio : ratio) * length;
}

/** Start of the label so that it stays inside `min..max`; if it does not fit, `min`. */
export function clampLabel(input: {
  center: number;
  size: number;
  min: number;
  max: number;
}): number {
  const { center, size, min, max } = input;
  return Math.max(min, Math.min(center - size / 2, max - size));
}

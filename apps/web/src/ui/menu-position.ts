export interface MenuPosition {
  left: number;
  top: number;
  /** Set when the list is taller than the window and has to scroll inside. */
  maxHeight: number | null;
}

/** Room kept between the list and the edges of the window, and between the list and its trigger. */
const EDGE = 8;
const GAP = 6;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Where a menu goes, in window coordinates: under its trigger, above it when there is no room
 * below, and always inside the window.
 */
export function placeMenu(
  trigger: { top: number; bottom: number; left: number; right: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  align: 'start' | 'end',
): MenuPosition {
  const wanted = align === 'start' ? trigger.left : trigger.right - size.width;
  const left = clamp(wanted, EDGE, viewport.width - EDGE - size.width);

  const available = viewport.height - 2 * EDGE;
  if (size.height > available) return { left, top: EDGE, maxHeight: available };

  const below = trigger.bottom + GAP;
  const above = trigger.top - GAP - size.height;
  const fitsBelow = below + size.height <= viewport.height - EDGE;
  const top = !fitsBelow && above >= EDGE ? above : below;
  return { left, top: clamp(top, EDGE, viewport.height - EDGE - size.height), maxHeight: null };
}

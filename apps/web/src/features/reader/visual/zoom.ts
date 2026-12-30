export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;
export const ZOOM_KEY_STEP = 0.2;
export const ZOOM_SLIDER_STEP = 0.1;

/** A wheel notch is far larger than this; the steps of a trackpad pinch are mostly smaller. */
const WHEEL_DELTA_LIMIT = 10;
const PIXELS_PER_LINE = 16;
const PIXELS_PER_PAGE = 800;

export function clampZoom(zoom: number): number {
  if (Number.isNaN(zoom)) return MIN_ZOOM;
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) * 100) / 100;
}

/** The next stop of the keys (1, 1.2, 1.4…) above or below `zoom`. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  // Whole hundredths: no float noise when adding steps.
  const min = MIN_ZOOM * 100;
  const step = ZOOM_KEY_STEP * 100;
  const steps = (Math.round(clampZoom(zoom) * 100) - min) / step;
  const nextSteps = direction === 1 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1;
  return clampZoom((min + nextSteps * step) / 100);
}

export function zoomForWheel(
  zoom: number,
  event: Pick<WheelEvent, 'deltaY' | 'deltaMode'>,
): number {
  const current = clampZoom(zoom);
  const unit =
    event.deltaMode === 1 ? PIXELS_PER_LINE : event.deltaMode === 2 ? PIXELS_PER_PAGE : 1;
  const delta = event.deltaY * unit;
  if (!delta) return current;

  const limited = Math.max(-WHEEL_DELTA_LIMIT, Math.min(WHEEL_DELTA_LIMIT, delta));
  const next = clampZoom(current * Math.exp(-limited / 100));
  // Two decimals would swallow the smallest trackpad steps, and the zoom would never move.
  return next === current ? clampZoom(current - Math.sign(delta) / 100) : next;
}

export function zoomForPinch(startZoom: number, startDistance: number, distance: number): number {
  if (!(startDistance > 0)) return clampZoom(startZoom);
  return clampZoom((startZoom * distance) / startDistance);
}

/** One axis: where in the page a point of the window is, 0 at its start and 1 at its end. */
export function fractionAt(point: number, pageStart: number, pageSize: number): number {
  return pageSize > 0 ? (point - pageStart) / pageSize : 0;
}

/**
 * One axis: the scroll that puts `fraction` of the page back under `point` of the window.
 * `pageOffset` is where the page starts, in document coordinates.
 */
export function scrollForFraction({
  fraction,
  point,
  pageOffset,
  pageSize,
}: {
  fraction: number;
  point: number;
  pageOffset: number;
  pageSize: number;
}): number {
  const scroll = pageOffset + fraction * pageSize - point;
  return Number.isFinite(scroll) ? Math.max(0, scroll) : 0;
}

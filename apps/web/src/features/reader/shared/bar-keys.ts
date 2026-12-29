import type { ProgressBarPosition } from '@estante/shared';
import { isBarReversed, isVerticalBar } from './bar-geometry';

const PAGE_JUMP = 10;

/**
 * The page (0-based) a key goes to on the focused bar, or `null` when the key is not of the bar and
 * is left to the reader. Arrows follow what is seen. Modifier keys are for the caller to check.
 */
export function barKeyTarget(input: {
  key: string;
  position: ProgressBarPosition;
  direction: 'ltr' | 'rtl';
  pageIndex: number;
  total: number;
}): number | null {
  const { key, position, direction, pageIndex, total } = input;
  if (position === 'hidden') return null;

  const last = Math.max(0, total - 1);
  const clamp = (page: number): number => Math.min(last, Math.max(0, page));
  const step = (delta: number): number => clamp(clamp(pageIndex) + delta);
  const vertical = isVerticalBar(position);
  const rightward = isBarReversed(position, direction) ? -1 : 1;

  switch (key) {
    case 'ArrowLeft':
      return vertical ? null : step(-rightward);
    case 'ArrowRight':
      return vertical ? null : step(rightward);
    case 'ArrowUp':
      return vertical ? step(-1) : null;
    case 'ArrowDown':
      return vertical ? step(1) : null;
    case 'Home':
      return 0;
    case 'End':
      return last;
    case 'PageUp':
      return step(-PAGE_JUMP);
    case 'PageDown':
      return step(PAGE_JUMP);
    default:
      return null;
  }
}

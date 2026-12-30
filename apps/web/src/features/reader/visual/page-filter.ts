import type { ReaderSettings } from '@estante/shared';

const WARM_SEPIA = 0.35;

/**
 * The CSS filter of each page image; `undefined` with the defaults, so that nothing is composited
 * for nothing. Gray comes before warm, so that both together give a warm gray.
 */
export function pageFilter({
  brightness,
  warmFilter,
  grayscale,
}: Pick<ReaderSettings['visual'], 'brightness' | 'warmFilter' | 'grayscale'>): string | undefined {
  const filters: string[] = [];
  if (grayscale) filters.push('grayscale(1)');
  if (warmFilter) filters.push(`sepia(${WARM_SEPIA})`);
  if (brightness < 100) filters.push(`brightness(${brightness}%)`);
  return filters.length > 0 ? filters.join(' ') : undefined;
}

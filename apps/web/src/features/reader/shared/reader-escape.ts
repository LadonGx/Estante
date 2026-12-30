export type EscapeTarget = 'panel' | 'autoReading' | 'endCard' | 'zoom' | 'back';

/**
 * What one press of Esc does: the first that applies, in this order. Full screen is checked before,
 * with `isFullscreenEscape`.
 */
export function escapeTarget(state: {
  panelOpen: boolean;
  autoReading?: boolean;
  endCardOpen: boolean;
  zoomed?: boolean;
}): EscapeTarget {
  if (state.panelOpen) return 'panel';
  if (state.autoReading) return 'autoReading';
  if (state.endCardOpen) return 'endCard';
  if (state.zoomed) return 'zoom';
  return 'back';
}

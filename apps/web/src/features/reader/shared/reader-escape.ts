export type EscapeTarget = 'panel' | 'endCard' | 'back';

/**
 * What one press of Esc does: the first that applies, in this order. Full screen is checked before,
 * with `isFullscreenEscape`.
 */
export function escapeTarget(state: { panelOpen: boolean; endCardOpen: boolean }): EscapeTarget {
  if (state.panelOpen) return 'panel';
  if (state.endCardOpen) return 'endCard';
  return 'back';
}

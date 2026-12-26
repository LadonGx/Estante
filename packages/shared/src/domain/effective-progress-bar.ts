import type { ProgressBarPosition } from '../schemas/enums';

/** The work's own choice wins; `null` follows the app setting. */
export function effectiveProgressBar(
  own: ProgressBarPosition | null,
  appDefault: ProgressBarPosition,
): ProgressBarPosition {
  return own ?? appDefault;
}

import {
  DEFAULT_APP_SETTINGS,
  effectiveProgressBar,
  type AppSettings,
  type ProgressBarPosition,
} from '@estante/shared';

/** 'left' when the bar is on the right, else 'right'. */
export function railSide(bar: ProgressBarPosition): 'left' | 'right' {
  return bar === 'right' ? 'left' : 'right';
}

/**
 * The bar to draw, or `null` while it is not known: the work has no choice of its own and the app
 * settings were not read (`undefined`). `null` settings = no row yet, the default (bottom).
 */
export function knownProgressBar(
  own: ProgressBarPosition | null,
  appSettings: Pick<AppSettings, 'progressBar'> | null | undefined,
): ProgressBarPosition | null {
  if (own === null && appSettings === undefined) return null;
  return effectiveProgressBar(own, appSettings?.progressBar ?? DEFAULT_APP_SETTINGS.progressBar);
}

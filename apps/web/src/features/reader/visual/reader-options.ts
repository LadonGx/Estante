import type { ReaderSettings } from '@estante/shared';
import type { Fit } from './page-size';

export type ReaderMode = ReaderSettings['visual']['mode'];

/** What this window shows for a stored mode. Never written back. */
export function shownMode(stored: ReaderMode, canShowDouble: boolean): ReaderMode {
  return stored === 'double' && !canShowDouble ? 'single' : stored;
}

/** The mode button: single → double → long strip → single. */
export function nextMode(shown: ReaderMode, canShowDouble: boolean): ReaderMode {
  if (shown === 'single') return canShowDouble ? 'double' : 'longStrip';
  return shown === 'double' ? 'longStrip' : 'single';
}

export type ReaderOption =
  | 'direction'
  | 'doubleOffset'
  | 'fit'
  | 'zoom'
  | 'stretchSmall'
  | 'cropBorders'
  | 'brightness'
  | 'warmFilter'
  | 'grayscale'
  | 'background'
  | 'autoTurnSeconds'
  | 'autoScrollMode'
  | 'autoScrollSpeed'
  | 'stripWidth'
  | 'stripGap'
  | 'scrollStep'
  | 'scrollStyle'
  | 'swipeToTurn'
  | 'progressBar';

/** The options the settings panel shows. `mode` is the one on screen. */
export function visibleOptions({
  mode,
  fit,
  stripWidth,
  autoScrollMode,
  inReader,
  touch,
}: {
  mode: ReaderMode;
  fit: Fit;
  stripWidth: number | null;
  autoScrollMode: 'continuous' | 'step';
  inReader: boolean;
  touch: boolean;
}): ReadonlySet<ReaderOption> {
  const strip = mode === 'longStrip';
  const rules: Record<ReaderOption, boolean> = {
    direction: !strip,
    doubleOffset: mode === 'double',
    fit: true,
    // Zoom is not saved: it only exists inside the reader.
    zoom: inReader,
    stretchSmall: !strip || stripWidth === null,
    cropBorders: true,
    brightness: true,
    warmFilter: true,
    grayscale: true,
    background: true,
    autoTurnSeconds: !strip || autoScrollMode === 'step',
    autoScrollMode: strip,
    autoScrollSpeed: strip && autoScrollMode === 'continuous',
    stripWidth: strip && fit !== 'original',
    stripGap: strip,
    scrollStep: strip,
    scrollStyle: strip,
    swipeToTurn: !strip && touch,
    progressBar: true,
  };
  return new Set((Object.keys(rules) as ReaderOption[]).filter((option) => rules[option]));
}

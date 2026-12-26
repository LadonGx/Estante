export interface DefaultReaderSettings {
  readonly visual: {
    readonly mode: 'single';
    readonly direction: null;
    readonly background: 'default';
    readonly fit: 'screen';
    readonly doubleOffset: false;
    readonly stretchSmall: false;
    readonly cropBorders: false;
    readonly brightness: 100;
    readonly warmFilter: false;
    readonly grayscale: false;
    readonly stripWidth: null;
    readonly stripGap: 0;
    readonly autoTurnSeconds: 10;
    readonly autoScrollMode: 'continuous';
    readonly autoScrollSpeed: 80;
    readonly scrollStep: 80;
    readonly scrollStyle: 'smooth';
    readonly swipeToTurn: true;
    readonly progressBar: null;
  };
  readonly text: {
    readonly theme: 'dark';
    readonly font: 'serif';
    readonly fontSize: 100;
    readonly columnWidthCh: 66;
    readonly progressBar: null;
  };
}

export const DEFAULT_READER_SETTINGS: DefaultReaderSettings = Object.freeze({
  visual: Object.freeze({
    mode: 'single',
    direction: null,
    background: 'default',
    fit: 'screen',
    doubleOffset: false,
    stretchSmall: false,
    cropBorders: false,
    brightness: 100,
    warmFilter: false,
    grayscale: false,
    stripWidth: null,
    stripGap: 0,
    autoTurnSeconds: 10,
    autoScrollMode: 'continuous',
    autoScrollSpeed: 80,
    scrollStep: 80,
    scrollStyle: 'smooth',
    swipeToTurn: true,
    progressBar: null,
  }),
  text: Object.freeze({
    theme: 'dark',
    font: 'serif',
    fontSize: 100,
    columnWidthCh: 66,
    progressBar: null,
  }),
});

/**
 * Resolves the effective reading direction for a work.
 * Explicit user choice wins; when `direction` is `null`, manga defaults to `rtl` and other kinds to `ltr`.
 */
export function effectiveDirection(
  settings: { readonly visual: { readonly direction: 'rtl' | 'ltr' | null } } | null,
  kind: 'manga' | 'comic' | 'book' | 'document',
): 'rtl' | 'ltr' {
  return settings?.visual.direction ?? (kind === 'manga' ? 'rtl' : 'ltr');
}

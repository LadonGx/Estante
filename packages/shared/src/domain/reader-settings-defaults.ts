export interface DefaultReaderSettings {
  readonly visual: {
    readonly mode: 'single';
    readonly direction: null;
    readonly background: 'default';
    readonly fit: 'screen';
  };
  readonly text: {
    readonly theme: 'dark';
    readonly font: 'serif';
    readonly fontSize: 100;
    readonly columnWidthCh: 66;
  };
}

export const DEFAULT_READER_SETTINGS: DefaultReaderSettings = Object.freeze({
  visual: Object.freeze({
    mode: 'single',
    direction: null,
    background: 'default',
    fit: 'screen',
  }),
  text: Object.freeze({
    theme: 'dark',
    font: 'serif',
    fontSize: 100,
    columnWidthCh: 66,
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

import type { ReaderSettings } from '@estante/shared';
import literataItalicUrl from '@fontsource-variable/literata/files/literata-latin-wght-italic.woff2?url';
import literataNormalUrl from '@fontsource-variable/literata/files/literata-latin-wght-normal.woff2?url';
import jakartaItalicUrl from '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-italic.woff2?url';
import jakartaNormalUrl from '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2?url';
import type { BookFontUrls } from './types';

// Family names registered by the app's fontsource imports (see styles/tokens.css:
// `--font-reading` and `--font-ui`), used to measure the `ch` width in the parent document.
const APP_FONT_FAMILY: Record<ReaderSettings['text']['font'], string> = {
  serif: 'Literata Variable',
  sans: 'Plus Jakarta Sans Variable',
};

const BASE_FONT_PX = 16;
/** Fallback `ch` width in `em` when the environment cannot measure text (jsdom). */
const FALLBACK_CH_EM = 0.55;

async function fetchFontBlob(sourceUrl: string): Promise<Blob> {
  const response = await fetch(sourceUrl);
  if (response.ok === false) {
    throw new Error(`Book font request failed (${response.status}): ${sourceUrl}`);
  }
  return response.blob();
}

let pendingFonts: Promise<BookFontUrls> | null = null;

/**
 * Fetches the four book fonts once and turns them into `blob:` URLs kept for the app's lifetime
 * (never revoked: the iframe CSP only allows `blob:`/`data:` fonts). Memoizes the promise so
 * concurrent and later callers share it; a rejection clears the memo so the next call retries.
 * Blob URLs are only created after all four downloads succeed, so a failed attempt leaks none.
 */
export function loadBookFonts(): Promise<BookFontUrls> {
  if (!pendingFonts) {
    const request = Promise.all([
      fetchFontBlob(literataNormalUrl),
      fetchFontBlob(literataItalicUrl),
      fetchFontBlob(jakartaNormalUrl),
      fetchFontBlob(jakartaItalicUrl),
    ]).then(([literataNormal, literataItalic, jakartaNormal, jakartaItalic]) => ({
      literataNormal: URL.createObjectURL(literataNormal),
      literataItalic: URL.createObjectURL(literataItalic),
      jakartaNormal: URL.createObjectURL(jakartaNormal),
      jakartaItalic: URL.createObjectURL(jakartaItalic),
    }));
    pendingFonts = request;
    request.catch(() => {
      if (pendingFonts === request) pendingFonts = null;
    });
  }
  return pendingFonts;
}

function measureZeroWidthPx(fontPx: number, family: string): number {
  try {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return 0;
    context.font = `${fontPx}px "${family}"`;
    const width = context.measureText('0').width;
    return Number.isFinite(width) && width > 0 ? width : 0;
  } catch {
    return 0;
  }
}

/**
 * Width in CSS px of one `ch` (the glyph "0") in the parent document for the chosen book font at
 * `fontSizePercent` (root 16 px). Falls back to `0.55 × font px` when measurement returns 0 or
 * is unavailable, as in jsdom. Always returns a positive number.
 */
export function measureChWidthPx(
  font: ReaderSettings['text']['font'],
  fontSizePercent: number,
): number {
  const fontPx =
    Number.isFinite(fontSizePercent) && fontSizePercent > 0
      ? (BASE_FONT_PX * fontSizePercent) / 100
      : BASE_FONT_PX;
  const measured = measureZeroWidthPx(fontPx, APP_FONT_FAMILY[font]);
  return measured > 0 ? measured : FALLBACK_CH_EM * fontPx;
}

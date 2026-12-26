import type { ReaderSettings } from '@estante/shared';
import type { BookFontUrls } from './types';

/** Only what changes the layout of the book: another text setting must not lay it out again. */
export type BookText = Pick<
  ReaderSettings['text'],
  'theme' | 'font' | 'fontSize' | 'columnWidthCh'
>;

/** Background / text / link colors of the book themes (spec 08 › Layout and appearance). */
export const BOOK_THEMES: Record<
  BookText['theme'],
  { background: string; text: string; link: string }
> = {
  paper: { background: '#FAF8F4', text: '#1C1917', link: '#6D28D9' },
  sepia: { background: '#F4ECD8', text: '#3B2F23', link: '#8B4513' },
  dark: { background: '#0A0B0F', text: '#E6E8F0', link: '#A78BFA' },
  oled: { background: '#000000', text: '#E5E7EB', link: '#A78BFA' },
};

/** `@font-face` family names declared inside the book iframe. */
export const BOOK_FONT_FAMILY = { serif: 'Estante Literata', sans: 'Estante Jakarta' } as const;

const DARK_THEMES: ReadonlySet<BookText['theme']> = new Set(['dark', 'oled']);

const MONOSPACE_STACK =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

// `:not()` accepts a complex selector list (Selectors Level 4): the `code *` / `pre *` / `kbd *` /
// `samp *` entries also keep descendants of those elements on the monospace stack, since they
// inherit it from their nearest code ancestor.
const BODY_TEXT_SELECTOR = 'body, body :not(code, pre, kbd, samp, code *, pre *, kbd *, samp *)';
const CODE_SELECTOR = 'code, pre, kbd, samp';

// Publisher CSS commonly sets `p { color: #222 }`, which would make text unreadable on the dark
// themes. The theme colors are therefore forced with `!important` on body and every descendant,
// except links (own rule) and replaced/media content (`img`, `svg`, video, audio, picture, canvas,
// MathML descendants) that keeps its own colors. Backgrounds are forced only on `html, body` so
// publisher boxes and figures keep theirs.
const BACKGROUND_SELECTOR = 'html, body';
const THEME_TEXT_SELECTOR =
  'body, body :not(a, a *, img, svg, svg *, video, audio, picture, canvas, math *)';
const LINK_COLOR_SELECTOR = 'a, a:link, a:visited, a *';

interface FontFaceRule {
  family: string;
  style: 'normal' | 'italic';
  weight: string;
  url: string;
}

function fontFaceRule({ family, style, weight, url }: FontFaceRule): string {
  return [
    '@font-face {',
    `  font-family: "${family}";`,
    `  font-style: ${style};`,
    `  font-weight: ${weight};`,
    '  font-display: block;',
    `  src: url("${url}") format("woff2");`,
    '}',
  ].join('\n');
}

/**
 * Stylesheet handed to foliate's `renderer.setStyles()`: the four book fonts as `@font-face`
 * rules, root font size, theme background/colors (forced with `!important` over publisher CSS,
 * except media and links), body font stack (keeping code elements monospace) and link color.
 * Every interpolated value is an enum, a finite number or a `blob:` URL.
 */
export function textSettingsToCss(text: BookText, fonts: BookFontUrls): string {
  const { theme, font, fontSize } = text;
  if (typeof fontSize !== 'number' || !Number.isFinite(fontSize)) {
    throw new RangeError('Book font size must be a finite number.');
  }

  const palette = BOOK_THEMES[theme];
  const colorScheme = DARK_THEMES.has(theme) ? 'dark' : 'light';
  const genericFamily = font === 'sans' ? 'sans-serif' : 'serif';
  const bodyFontFamily = `"${BOOK_FONT_FAMILY[font]}", ${genericFamily}`;

  return [
    fontFaceRule({
      family: BOOK_FONT_FAMILY.serif,
      style: 'normal',
      weight: '200 900',
      url: fonts.literataNormal,
    }),
    fontFaceRule({
      family: BOOK_FONT_FAMILY.serif,
      style: 'italic',
      weight: '200 900',
      url: fonts.literataItalic,
    }),
    fontFaceRule({
      family: BOOK_FONT_FAMILY.sans,
      style: 'normal',
      weight: '200 800',
      url: fonts.jakartaNormal,
    }),
    fontFaceRule({
      family: BOOK_FONT_FAMILY.sans,
      style: 'italic',
      weight: '200 800',
      url: fonts.jakartaItalic,
    }),
    [
      'html {',
      `  font-size: ${fontSize}%;`,
      `  background: ${palette.background};`,
      `  color: ${palette.text};`,
      `  color-scheme: ${colorScheme};`,
      '}',
    ].join('\n'),
    [`${BACKGROUND_SELECTOR} {`, `  background: ${palette.background} !important;`, '}'].join('\n'),
    [`${BODY_TEXT_SELECTOR} {`, `  font-family: ${bodyFontFamily} !important;`, '}'].join('\n'),
    [`${CODE_SELECTOR} {`, `  font-family: ${MONOSPACE_STACK} !important;`, '}'].join('\n'),
    [`${THEME_TEXT_SELECTOR} {`, `  color: ${palette.text} !important;`, '}'].join('\n'),
    [`${LINK_COLOR_SELECTOR} {`, `  color: ${palette.link} !important;`, '}'].join('\n'),
  ].join('\n');
}

/** Converts the column width from `ch` to CSS px, as foliate's `max-inline-size` needs px. */
export function columnWidthPx(columnWidthCh: number, chWidthPx: number): number {
  return Math.round(columnWidthCh * chWidthPx);
}

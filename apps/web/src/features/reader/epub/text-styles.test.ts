import type { ReaderSettings } from '@estante/shared';
import { describe, expect, it } from 'vitest';
import { BOOK_FONT_FAMILY, BOOK_THEMES, columnWidthPx, textSettingsToCss } from './text-styles';
import type { BookFontUrls } from './types';

const FONTS: BookFontUrls = {
  literataNormal: 'blob:http://localhost/literata-normal',
  literataItalic: 'blob:http://localhost/literata-italic',
  jakartaNormal: 'blob:http://localhost/jakarta-normal',
  jakartaItalic: 'blob:http://localhost/jakarta-italic',
};

const TEXT: ReaderSettings['text'] = {
  theme: 'paper',
  font: 'serif',
  fontSize: 100,
  columnWidthCh: 66,
};

const BODY_TEXT_SELECTOR = 'body, body :not(code, pre, kbd, samp, code *, pre *, kbd *, samp *)';
const THEME_TEXT_SELECTOR =
  'body, body :not(a, a *, img, svg, svg *, video, audio, picture, canvas, math *)';
const LINK_COLOR_SELECTOR = 'a, a:link, a:visited, a *';

/** Body of the first CSS rule whose selector is exactly `selector`. */
function ruleBody(css: string, selector: string): string {
  const ruleStart = css.indexOf(`${selector} {`);
  expect(ruleStart, `missing rule for ${selector}`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf('{', ruleStart);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

describe('BOOK_THEMES', () => {
  it('defines the four theme palettes of the spec', () => {
    expect(BOOK_THEMES).toEqual({
      paper: { background: '#FAF8F4', text: '#1C1917', link: '#6D28D9' },
      sepia: { background: '#F4ECD8', text: '#3B2F23', link: '#8B4513' },
      dark: { background: '#0A0B0F', text: '#E6E8F0', link: '#A78BFA' },
      oled: { background: '#000000', text: '#E5E7EB', link: '#A78BFA' },
    });
  });
});

describe('textSettingsToCss', () => {
  it.each([
    ['paper', '#FAF8F4', '#1C1917', '#6D28D9', 'light'],
    ['sepia', '#F4ECD8', '#3B2F23', '#8B4513', 'light'],
    ['dark', '#0A0B0F', '#E6E8F0', '#A78BFA', 'dark'],
    ['oled', '#000000', '#E5E7EB', '#A78BFA', 'dark'],
  ] as const)(
    'applies the %s theme colors, link color and %s color-scheme',
    (theme, background, textColor, linkColor, colorScheme) => {
      const css = textSettingsToCss({ ...TEXT, theme }, FONTS);

      const html = ruleBody(css, 'html');
      expect(html).toContain(`background: ${background};`);
      expect(html).toContain(`color: ${textColor};`);
      expect(html).toContain(`color-scheme: ${colorScheme};`);
      expect(html).not.toContain(
        colorScheme === 'dark' ? 'color-scheme: light;' : 'color-scheme: dark;',
      );

      expect(ruleBody(css, 'html, body')).toContain(`background: ${background} !important;`);
      expect(ruleBody(css, THEME_TEXT_SELECTOR)).toContain(`color: ${textColor} !important;`);
      expect(ruleBody(css, LINK_COLOR_SELECTOR)).toContain(`color: ${linkColor} !important;`);
    },
  );

  it('forces the theme text color over publisher CSS, excluding links and media', () => {
    const css = textSettingsToCss({ ...TEXT, theme: 'dark' }, FONTS);

    expect(css).toContain(`${THEME_TEXT_SELECTOR} {`);
    expect(THEME_TEXT_SELECTOR).toContain(
      ':not(a, a *, img, svg, svg *, video, audio, picture, canvas, math *)',
    );
    expect(ruleBody(css, THEME_TEXT_SELECTOR)).toBe('\n  color: #E6E8F0 !important;\n');

    // Media and MathML content are excluded from the forced color; no rule targets them directly.
    for (const excluded of [
      'a',
      'a *',
      'img',
      'svg',
      'svg *',
      'video',
      'audio',
      'picture',
      'canvas',
      'math *',
    ]) {
      expect(THEME_TEXT_SELECTOR).toContain(excluded);
    }
    // Media names appear only inside the `:not()` exclusion list, never as rule targets.
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((match) => match[1]!.trim());
    const mediaSelectors = selectors.filter((selector) =>
      /\b(img|svg|video|audio|picture|canvas|math)\b/.test(selector),
    );
    expect(mediaSelectors.length).toBeGreaterThan(0);
    for (const selector of mediaSelectors) {
      expect(selector).toContain(':not(');
    }
  });

  it('forces the theme background only on html and body, never on other elements', () => {
    const css = textSettingsToCss({ ...TEXT, theme: 'oled' }, FONTS);

    expect(ruleBody(css, 'html')).toContain('background: #000000;');
    expect(ruleBody(css, 'html, body')).toBe('\n  background: #000000 !important;\n');
    // Only the `html` and `html, body` rules declare a background.
    expect(css.match(/background:/g)).toHaveLength(2);
  });

  it('colors links and their descendants with the theme link color using !important', () => {
    const css = textSettingsToCss({ ...TEXT, theme: 'sepia' }, FONTS);

    expect(css).toContain(`${LINK_COLOR_SELECTOR} {`);
    expect(ruleBody(css, LINK_COLOR_SELECTOR)).toBe('\n  color: #8B4513 !important;\n');
  });

  it('declares four @font-face rules with the blob URLs, weights and font-display', () => {
    expect(BOOK_FONT_FAMILY).toEqual({ serif: 'Estante Literata', sans: 'Estante Jakarta' });

    const css = textSettingsToCss({ ...TEXT, font: 'sans' }, FONTS);
    const faces = css.match(/@font-face\s*\{[^}]*\}/g) ?? [];
    expect(faces).toHaveLength(4);

    const expected = [
      {
        family: 'Estante Literata',
        style: 'normal',
        weight: '200 900',
        url: FONTS.literataNormal,
      },
      {
        family: 'Estante Literata',
        style: 'italic',
        weight: '200 900',
        url: FONTS.literataItalic,
      },
      { family: 'Estante Jakarta', style: 'normal', weight: '200 800', url: FONTS.jakartaNormal },
      { family: 'Estante Jakarta', style: 'italic', weight: '200 800', url: FONTS.jakartaItalic },
    ];

    expected.forEach((face, index) => {
      expect(faces[index]).toContain(`font-family: "${face.family}";`);
      expect(faces[index]).toContain(`font-style: ${face.style};`);
      expect(faces[index]).toContain(`font-weight: ${face.weight};`);
      expect(faces[index]).toContain('font-display: block;');
      expect(faces[index]).toContain(`src: url("${face.url}") format("woff2");`);
    });

    // Every font URL is declared exactly once.
    for (const url of Object.values(FONTS)) {
      expect(css.split(url)).toHaveLength(2);
    }
  });

  it('uses the Literata stack for serif and the Jakarta stack for sans with !important', () => {
    const serifCss = textSettingsToCss({ ...TEXT, font: 'serif' }, FONTS);
    expect(ruleBody(serifCss, BODY_TEXT_SELECTOR)).toContain(
      'font-family: "Estante Literata", serif !important;',
    );

    const sansCss = textSettingsToCss({ ...TEXT, font: 'sans' }, FONTS);
    expect(ruleBody(sansCss, BODY_TEXT_SELECTOR)).toContain(
      'font-family: "Estante Jakarta", sans-serif !important;',
    );
  });

  it('keeps code, pre, kbd and samp (and their descendants) on a monospace stack', () => {
    const css = textSettingsToCss(TEXT, FONTS);

    expect(BODY_TEXT_SELECTOR).toContain(
      'body :not(code, pre, kbd, samp, code *, pre *, kbd *, samp *)',
    );
    expect(css).toContain(`${BODY_TEXT_SELECTOR} {`);
    const code = ruleBody(css, 'code, pre, kbd, samp');
    expect(code).toMatch(/font-family: [^;]*monospace[^;]*;/);
    expect(code).not.toContain('Estante Literata');
    expect(code).not.toContain('Estante Jakarta');
  });

  it('sets the root font size from fontSize and rejects non-finite values', () => {
    expect(ruleBody(textSettingsToCss({ ...TEXT, fontSize: 140 }, FONTS), 'html')).toContain(
      'font-size: 140%;',
    );
    expect(ruleBody(textSettingsToCss({ ...TEXT, fontSize: 50 }, FONTS), 'html')).toContain(
      'font-size: 50%;',
    );

    expect(() => textSettingsToCss({ ...TEXT, fontSize: Number.NaN }, FONTS)).toThrow(RangeError);
    expect(() => textSettingsToCss({ ...TEXT, fontSize: Number.POSITIVE_INFINITY }, FONTS)).toThrow(
      RangeError,
    );
  });
});

describe('columnWidthPx', () => {
  it('rounds columnWidthCh × chWidthPx to the nearest pixel', () => {
    expect(columnWidthPx(66, 8.8)).toBe(581);
    expect(columnWidthPx(50, 8)).toBe(400);
    expect(columnWidthPx(55, 8.5)).toBe(468);
    expect(columnWidthPx(10, 1.26)).toBe(13);
    expect(columnWidthPx(72, 9.15)).toBe(659);
    expect(columnWidthPx(0, 8.8)).toBe(0);
  });
});

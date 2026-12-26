import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseThemeBlock, type Theme } from './parse-tokens';

/**
 * WCAG contrast of the color pairs the CSS modules put on screen, computed from the token values.
 * Text needs 4.5:1; icons and dots that carry meaning need 3:1.
 */

const TEXT = 4.5;
const GRAPHIC = 3;

interface Rgb {
  r: number;
  g: number;
  b: number;
  a: number;
}

const WHITE: Rgb = { r: 255, g: 255, b: 255, a: 1 };
const BLACK: Rgb = { r: 0, g: 0, b: 0, a: 1 };

function parseColor(value: string): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
  if (hex !== undefined) {
    const int = Number.parseInt(hex, 16);
    return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255, a: 1 };
  }
  const parts = /^rgba\(([^)]+)\)$/.exec(value)?.[1]?.split(',').map(Number);
  if (parts?.length === 4) {
    const [r = 0, g = 0, b = 0, a = 1] = parts;
    return { r, g, b, a };
  }
  throw new Error(`Unsupported color: ${value}`);
}

/** Alpha compositing; `bottom` is opaque. */
function over(top: Rgb, bottom: Rgb): Rgb {
  const channel = (t: number, b: number): number => t * top.a + b * (1 - top.a);
  return {
    r: channel(top.r, bottom.r),
    g: channel(top.g, bottom.g),
    b: channel(top.b, bottom.b),
    a: 1,
  };
}

/** `color-mix(in srgb, color p%, transparent)` and `opacity`. */
function fade(color: Rgb, alpha: number): Rgb {
  return { ...color, a: color.a * alpha };
}

/** `filter: brightness(factor)`. */
function brightness(color: Rgb, factor: number): Rgb {
  return { r: color.r * factor, g: color.g * factor, b: color.b * factor, a: color.a };
}

function luminance({ r, g, b }: Rgb): number {
  const [lr, lg, lb] = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(first: Rgb, second: Rgb): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
}

type Token = (name: string) => Rgb;

interface Pair {
  name: string;
  min: number;
  colors: (token: Token) => [Rgb, Rgb];
}

function plain(foreground: string, background: string, where: string, min = TEXT): Pair {
  return {
    name: `${foreground} on ${background} (${where})`,
    min,
    colors: (t) => [t(foreground), t(background)],
  };
}

/** A token tinted over another, the `color-mix(..., transparent)` selected states. */
function tinted(token: Token, tint: string, amount: number, base: string): Rgb {
  return over(fade(token(tint), amount), token(base));
}

/** White text on a fill, in its resting, hover (0.92) and busy (0.85) brightness. */
function filled(fill: string, where: string): Pair[] {
  return [1, 0.92, 0.85].map((factor) => ({
    name: `white on ${fill} x${factor} (${where})`,
    min: TEXT,
    colors: (t) => [brightness(WHITE, factor), brightness(t(fill), factor)],
  }));
}

/** Link-buttons that lower their opacity on hover: text and fill blend with the backdrop. */
function fadedFill(opacity: number, backdrop: string, where: string): Pair {
  return {
    name: `white on --fill at opacity ${opacity} over ${backdrop} (${where})`,
    min: TEXT,
    colors: (t) => [
      over(fade(WHITE, opacity), t(backdrop)),
      over(fade(t('--fill'), opacity), t(backdrop)),
    ],
  };
}

const PAIRS: readonly Pair[] = [
  ...['--bg', '--surface', '--elevated', '--reader-bg'].flatMap((background) => [
    plain('--text', background, 'titles and body; state pills and toasts on --elevated'),
    plain('--muted', background, 'metadata; neutral pill and toast description on --elevated'),
    plain('--accent-text', background, 'links, active tab, toast action'),
  ]),
  plain('--dim', '--bg', 'finished files'),
  plain('--dim', '--surface', 'finished files'),
  {
    name: '--dim on a hovered finished row of the work page',
    min: TEXT,
    colors: (t) => [t('--dim'), tinted(t, '--surface', 0.55, '--bg')],
  },
  {
    name: '--muted on a hovered finished file of the reader drawer',
    min: TEXT,
    colors: (t) => [t('--muted'), tinted(t, '--elevated', 0.7, '--surface')],
  },

  plain('--danger', '--bg', 'field errors, destructive text buttons'),
  plain('--danger', '--surface', 'menu item, dialog errors'),
  plain('--danger', '--elevated', 'selection bar, hovered destructive item'),

  ...filled('--fill', 'primary button, badges, play, call to action'),
  ...filled('--danger-fill', 'destructive button'),
  fadedFill(0.9, '--reader-bg', 'reader link button'),
  fadedFill(0.9, '--elevated', 'continue reading play'),
  fadedFill(0.92, '--bg', 'work hero call to action'),

  ...['--bg', '--surface', '--elevated'].map((base): Pair => ({
    name: `--accent-text on the accent pill over ${base}`,
    min: TEXT,
    colors: (t) => [t('--accent-text'), tinted(t, '--accent', 0.16, base)],
  })),
  ...['--surface', '--elevated'].map((base): Pair => ({
    name: `--text on an 18% accent tint over ${base} (selected options, tool rails)`,
    min: TEXT,
    colors: (t) => [t('--text'), tinted(t, '--accent', 0.18, base)],
  })),
  {
    name: '--muted on the selected work of the move dialog',
    min: TEXT,
    colors: (t) => [t('--muted'), tinted(t, '--accent', 0.12, '--elevated')],
  },
  ...[BLACK, WHITE].map((cover, index): Pair => ({
    name: `--text on the year pill over a ${index === 0 ? 'black' : 'white'} cover`,
    min: TEXT,
    colors: (t) => [t('--text'), over(fade(t('--surface'), 0.88), cover)],
  })),

  plain('--text', '--surface', 'hovered toast close button'),
  plain('--success', '--elevated', 'pill dot', GRAPHIC),
  plain('--danger', '--elevated', 'pill dot', GRAPHIC),
  plain('--accent', '--elevated', 'progress bar', GRAPHIC),
  ...[
    ['--success', '--success', GRAPHIC],
    ['--danger', '--danger', TEXT],
    ['--accent-text', '--accent', GRAPHIC],
  ].map(([icon, tint, min]): Pair => {
    const [iconToken, tintToken] = [String(icon), String(tint)];
    return {
      name: `${iconToken} toast icon on its circle`,
      min: Number(min),
      colors: (t) => [t(iconToken), tinted(t, tintToken, 0.16, '--surface')],
    };
  }),
];

const tokensCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'tokens.css'), 'utf8');

describe.each<Theme>(['matte', 'oled', 'light'])('contrast in the %s theme', (theme) => {
  const declared = parseThemeBlock(tokensCss, theme);
  const token: Token = (name) => {
    const value = declared[name];
    if (value === undefined) throw new Error(`${theme} does not declare ${name}`);
    return parseColor(value);
  };

  it.each(PAIRS)('$name', ({ colors, min }) => {
    const [foreground, background] = colors(token);

    expect(contrast(foreground, background)).toBeGreaterThanOrEqual(min);
  });
});

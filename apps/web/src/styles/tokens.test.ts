import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Theme = 'matte' | 'oled' | 'light';

const expectedTokens: Record<Theme, Record<string, string>> = {
  matte: {
    '--bg': '#0a0b0f',
    '--surface': '#121520',
    '--elevated': '#181c2b',
    '--border': 'rgba(255, 255, 255, 0.08)',
    '--text': '#f2f4fa',
    '--muted': '#939bb2',
    '--accent': '#8b5cf6',
    '--success': '#22c55e',
    '--warning': '#f5b041',
    '--reader-bg': '#050608',
  },
  oled: {
    '--bg': '#000000',
    '--surface': '#0a0b0f',
    '--elevated': '#12141c',
    '--border': 'rgba(255, 255, 255, 0.1)',
    '--text': '#f5f6fa',
    '--muted': '#8e95aa',
    '--accent': '#8b5cf6',
    '--success': '#22c55e',
    '--warning': '#f5b041',
    '--reader-bg': '#000000',
  },
  light: {
    '--bg': '#f4f5f8',
    '--surface': '#ffffff',
    '--elevated': '#eceef4',
    '--border': 'rgba(15, 23, 42, 0.1)',
    '--text': '#121420',
    '--muted': '#5b6278',
    '--accent': '#7c3aed',
    '--success': '#15803d',
    '--warning': '#d97706',
    '--reader-bg': '#faf8f4',
  },
};

function readStyle(file: string): string {
  return readFileSync(new URL(file, import.meta.url), 'utf8');
}

function parseThemeBlock(css: string, theme: Theme): Record<string, string> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rulePattern = /([^{}]+)\{([^{}]*)\}/g;
  const declarations: Record<string, string> = {};

  for (const match of withoutComments.matchAll(rulePattern)) {
    const selector = (match[1] ?? '').trim();
    const body = match[2] ?? '';
    const isThemeBlock =
      selector.includes(`[data-theme='${theme}']`) ||
      selector.includes(`[data-theme="${theme}"]`) ||
      (theme === 'matte' && /(^|,)\s*:root\s*(,|$)/.test(selector));
    if (!isThemeBlock) {
      continue;
    }

    for (const declaration of body.matchAll(/(--[a-z-]+)\s*:\s*([^;]+);/g)) {
      const name = declaration[1];
      const value = (declaration[2] ?? '').trim();
      if (name !== undefined) {
        declarations[name] = value;
      }
    }
  }

  return declarations;
}

describe('design tokens', () => {
  const tokensCss = readStyle('./tokens.css');

  for (const theme of Object.keys(expectedTokens) as Theme[]) {
    describe(`${theme} theme`, () => {
      const declared = parseThemeBlock(tokensCss, theme);

      for (const [token, value] of Object.entries(expectedTokens[theme])) {
        it(`declares ${token} with ${value}`, () => {
          expect(declared[token]).toBe(value);
        });
      }
    });
  }

  it('declares the self-hosted font stacks', () => {
    expect(tokensCss).toContain("'Plus Jakarta Sans Variable', system-ui, sans-serif");
    expect(tokensCss).toContain("'Sora Variable'");
    expect(tokensCss).toContain("'JetBrains Mono Variable', ui-monospace, monospace");
    expect(tokensCss).toContain("'Literata Variable', Georgia, serif");
  });
});

describe('self-hosted styles', () => {
  it('fonts.css has no external URL', () => {
    const fontsCss = readStyle('./fonts.css');
    expect(fontsCss).not.toMatch(/https?:\/\//);
  });

  it('global.css has no external URL', () => {
    const globalCss = readStyle('./global.css');
    expect(globalCss).not.toMatch(/https?:\/\//);
  });
});

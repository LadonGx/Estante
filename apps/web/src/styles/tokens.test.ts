import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseThemeBlock, type Theme } from './parse-tokens';

const expectedTokens: Record<Theme, Record<string, string>> = {
  matte: {
    '--bg': '#0a0b0f',
    '--surface': '#121520',
    '--elevated': '#1b2030',
    '--border': 'rgba(255, 255, 255, 0.08)',
    '--text': '#f2f4fa',
    '--muted': '#9aa2b8',
    '--dim': '#7c849b',
    '--accent': '#8b5cf6',
    '--fill': '#7a48ee',
    '--accent-text': '#c4b0ff',
    '--accent-soft': 'rgba(139, 92, 246, 0.24)',
    '--success': '#3ed07a',
    '--warning': '#f5b041',
    '--danger': '#ff8b8b',
    '--danger-fill': '#c93a3a',
    '--skeleton': 'rgba(148, 163, 220, 0.15)',
    '--reader-bg': '#050608',
  },
  oled: {
    '--bg': '#000000',
    '--surface': '#0d0f15',
    '--elevated': '#171a24',
    '--border': 'rgba(255, 255, 255, 0.1)',
    '--text': '#f2f4fa',
    '--muted': '#9aa2b8',
    '--dim': '#7c849b',
    '--accent': '#8b5cf6',
    '--fill': '#7a48ee',
    '--accent-text': '#c4b0ff',
    '--accent-soft': 'rgba(139, 92, 246, 0.24)',
    '--success': '#3ed07a',
    '--warning': '#f5b041',
    '--danger': '#ff8b8b',
    '--danger-fill': '#c93a3a',
    '--skeleton': 'rgba(148, 163, 220, 0.15)',
    '--reader-bg': '#000000',
  },
  light: {
    '--bg': '#f4f5f8',
    '--surface': '#ffffff',
    '--elevated': '#e7eaf1',
    '--border': 'rgba(15, 23, 42, 0.1)',
    '--text': '#121420',
    '--muted': '#565d73',
    '--dim': '#646b81',
    '--accent': '#7c3aed',
    '--fill': '#7c3aed',
    '--accent-text': '#6d28d9',
    '--accent-soft': 'rgba(124, 58, 237, 0.13)',
    '--success': '#15803d',
    '--warning': '#d97706',
    '--danger': '#c02626',
    '--danger-fill': '#c93a3a',
    '--skeleton': 'rgba(15, 23, 42, 0.1)',
    '--reader-bg': '#faf8f4',
  },
};

function readStyle(file: string): string {
  return readFileSync(new URL(file, import.meta.url), 'utf8');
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

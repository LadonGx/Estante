import { describe, expect, it } from 'vitest';
import { DEFAULT_READER_SETTINGS, effectiveDirection } from './reader-settings-defaults';

describe('DEFAULT_READER_SETTINGS', () => {
  it('matches the spec defaults and is deeply frozen', () => {
    expect(DEFAULT_READER_SETTINGS).toEqual({
      visual: {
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
      },
      text: {
        theme: 'dark',
        font: 'serif',
        fontSize: 100,
        columnWidthCh: 66,
        progressBar: null,
      },
    });

    expect(Object.isFrozen(DEFAULT_READER_SETTINGS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_READER_SETTINGS.visual)).toBe(true);
    expect(Object.isFrozen(DEFAULT_READER_SETTINGS.text)).toBe(true);
  });
});

describe('effectiveDirection', () => {
  const kinds = ['manga', 'comic', 'book', 'document'] as const;

  it.each([
    { settings: null, kind: 'manga' as const, expected: 'rtl' as const },
    { settings: null, kind: 'comic' as const, expected: 'ltr' as const },
    { settings: null, kind: 'book' as const, expected: 'ltr' as const },
    { settings: null, kind: 'document' as const, expected: 'ltr' as const },
    { settings: DEFAULT_READER_SETTINGS, kind: 'manga' as const, expected: 'rtl' as const },
    { settings: DEFAULT_READER_SETTINGS, kind: 'comic' as const, expected: 'ltr' as const },
    { settings: DEFAULT_READER_SETTINGS, kind: 'book' as const, expected: 'ltr' as const },
    { settings: DEFAULT_READER_SETTINGS, kind: 'document' as const, expected: 'ltr' as const },
    ...kinds.map((kind) => ({
      settings: { visual: { direction: 'rtl' as const } },
      kind,
      expected: 'rtl' as const,
    })),
    ...kinds.map((kind) => ({
      settings: { visual: { direction: 'ltr' as const } },
      kind,
      expected: 'ltr' as const,
    })),
  ])('resolves $kind with $settings -> $expected', ({ settings, kind, expected }) => {
    expect(effectiveDirection(settings, kind)).toBe(expected);
  });
});

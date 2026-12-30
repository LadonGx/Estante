import { describe, expect, it } from 'vitest';
import { nextMode, shownMode, visibleOptions, type ReaderOption } from './reader-options';

type Context = Parameters<typeof visibleOptions>[0];

const options = (context: Partial<Context> = {}) =>
  [
    ...visibleOptions({
      mode: 'single',
      fit: 'screen',
      stripWidth: null,
      autoScrollMode: 'continuous',
      inReader: true,
      touch: false,
      ...context,
    }),
  ].sort();

const sorted = (...list: ReaderOption[]) => list.sort();

const EVERY_MODE: ReaderOption[] = [
  'fit',
  'zoom',
  'stretchSmall',
  'cropBorders',
  'brightness',
  'warmFilter',
  'grayscale',
  'background',
  'progressBar',
];

describe('shownMode', () => {
  it('shows one page in place of a double page the window cannot show', () => {
    expect(shownMode('double', false)).toBe('single');
    expect(shownMode('double', true)).toBe('double');
    expect(shownMode('single', false)).toBe('single');
    expect(shownMode('longStrip', false)).toBe('longStrip');
  });
});

describe('nextMode', () => {
  it('goes through the three modes', () => {
    expect(nextMode('single', true)).toBe('double');
    expect(nextMode('double', true)).toBe('longStrip');
    expect(nextMode('longStrip', true)).toBe('single');
  });

  it('skips double page when the window cannot show it', () => {
    expect(nextMode('single', false)).toBe('longStrip');
    expect(nextMode('longStrip', false)).toBe('single');
  });
});

describe('visibleOptions', () => {
  it('lists the options of single page', () => {
    expect(options()).toEqual(sorted(...EVERY_MODE, 'direction', 'autoTurnSeconds'));
  });

  it('adds the offset in double page', () => {
    expect(options({ mode: 'double' })).toEqual(
      sorted(...EVERY_MODE, 'direction', 'autoTurnSeconds', 'doubleOffset'),
    );
  });

  it('lists the options of long strip with continuous automatic scroll', () => {
    expect(options({ mode: 'longStrip' })).toEqual(
      sorted(
        ...EVERY_MODE,
        'autoScrollMode',
        'autoScrollSpeed',
        'stripWidth',
        'stripGap',
        'scrollStep',
        'scrollStyle',
      ),
    );
  });

  it('asks for seconds instead of speed with automatic scroll by step', () => {
    const list = options({ mode: 'longStrip', autoScrollMode: 'step' });
    expect(list).toContain('autoTurnSeconds');
    expect(list).not.toContain('autoScrollSpeed');
  });

  it('hides stretch once the column width is set, only in long strip', () => {
    expect(options({ mode: 'longStrip', stripWidth: 62 })).not.toContain('stretchSmall');
    expect(options({ mode: 'longStrip', stripWidth: 62 })).toContain('stripWidth');
    expect(options({ mode: 'single', stripWidth: 62 })).toContain('stretchSmall');
  });

  it('hides the column width with original', () => {
    expect(options({ mode: 'longStrip', fit: 'original' })).not.toContain('stripWidth');
    expect(options({ mode: 'longStrip', fit: 'width' })).toContain('stripWidth');
  });

  it('shows zoom only in the reader', () => {
    expect(options({ inReader: false })).not.toContain('zoom');
  });

  it('shows swipe only in the paged modes on a touch screen', () => {
    expect(options({ touch: true })).toContain('swipeToTurn');
    expect(options({ mode: 'double', touch: true })).toContain('swipeToTurn');
    expect(options({ mode: 'longStrip', touch: true })).not.toContain('swipeToTurn');
    expect(options({ touch: false })).not.toContain('swipeToTurn');
  });
});

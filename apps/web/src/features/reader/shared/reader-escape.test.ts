import { describe, expect, it } from 'vitest';
import { escapeTarget } from './reader-escape';

describe('escapeTarget', () => {
  it.each([
    [true, true, 'panel'],
    [true, false, 'panel'],
    [false, true, 'endCard'],
    [false, false, 'back'],
  ])('with panel %s and end card %s closes: %s', (panelOpen, endCardOpen, expected) => {
    expect(escapeTarget({ panelOpen, endCardOpen })).toBe(expected);
  });

  it('goes panel, automatic reading, end card, zoom and then back', () => {
    const all = { panelOpen: true, autoReading: true, endCardOpen: true, zoomed: true };
    expect(escapeTarget(all)).toBe('panel');
    expect(escapeTarget({ ...all, panelOpen: false })).toBe('autoReading');
    expect(escapeTarget({ ...all, panelOpen: false, autoReading: false })).toBe('endCard');
    const zoomed = { panelOpen: false, autoReading: false, endCardOpen: false, zoomed: true };
    expect(escapeTarget(zoomed)).toBe('zoom');
    expect(escapeTarget({ ...zoomed, zoomed: false })).toBe('back');
  });
});

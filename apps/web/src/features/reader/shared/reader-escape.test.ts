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
});

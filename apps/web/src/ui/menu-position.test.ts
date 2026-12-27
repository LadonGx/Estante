import { describe, expect, it } from 'vitest';
import { placeMenu } from './menu-position';

const viewport = { width: 400, height: 600 };
const size = { width: 200, height: 180 };
const at = (top: number, left: number) => ({ top, bottom: top + 36, left, right: left + 36 });

describe('placeMenu', () => {
  it('goes under the trigger, aligned to its start or end', () => {
    expect(placeMenu(at(100, 100), size, viewport, 'start')).toEqual({
      left: 100,
      top: 142,
      maxHeight: null,
    });
    expect(placeMenu(at(100, 300), size, viewport, 'end').left).toBe(136);
  });

  it('goes above the trigger when there is no room below', () => {
    expect(placeMenu(at(500, 100), size, viewport, 'start').top).toBe(314);
  });

  it('never leaves the window on the left or the right', () => {
    expect(placeMenu(at(100, 0), size, viewport, 'end').left).toBe(8);
    expect(placeMenu(at(100, 380), size, viewport, 'start').left).toBe(192);
  });

  it('stays inside the window when it fits neither below nor above', () => {
    const tall = { width: 200, height: 400 };
    expect(placeMenu(at(280, 100), tall, viewport, 'start').top).toBe(192);
    // A trigger scrolled out of the window.
    expect(placeMenu(at(-200, 100), size, viewport, 'start').top).toBe(8);
  });

  it('scrolls inside when it is taller than the window', () => {
    expect(placeMenu(at(100, 100), { width: 200, height: 900 }, viewport, 'start')).toEqual({
      left: 100,
      top: 8,
      maxHeight: 584,
    });
  });
});

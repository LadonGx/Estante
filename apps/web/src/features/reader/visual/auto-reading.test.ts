import { describe, expect, it } from 'vitest';
import { clockSeconds, scrollAdvance, startClock, tickClock, type TurnClock } from './auto-reading';

/** Runs `ms` of 100 ms frames and counts how many times the clock fired. */
function run(clock: TurnClock, ms: number, seconds: number, paused = false) {
  let fired = 0;
  let current = clock;
  for (let time = 0; time < ms; time += 100) {
    const tick = tickClock(current, { elapsedMs: 100, paused, seconds });
    current = tick.clock;
    if (tick.fire) fired += 1;
  }
  return { clock: current, fired };
}

describe('turn clock', () => {
  it('fires once when the time is over and starts again', () => {
    const almost = run(startClock(3), 2900, 3);
    expect(almost.fired).toBe(0);
    const tick = tickClock(almost.clock, { elapsedMs: 100, paused: false, seconds: 3 });
    expect(tick).toEqual({ clock: { remainingMs: 3000 }, fire: true });
    expect(run(startClock(3), 9000, 3).fired).toBe(3);
  });

  it('does not count time while paused', () => {
    const paused = run(startClock(5), 60_000, 5, true);
    expect(paused).toEqual({ clock: { remainingMs: 5000 }, fired: 0 });
  });

  it('counts a frame after a sleeping tab as 250 ms', () => {
    const tick = tickClock(startClock(3), { elapsedMs: 60_000, paused: false, seconds: 3 });
    expect(tick).toEqual({ clock: { remainingMs: 2750 }, fire: false });
  });

  it('shortens the wait at once without firing by itself', () => {
    const { clock } = run(startClock(30), 10_000, 30);
    const shorter = tickClock(clock, { elapsedMs: 0, paused: false, seconds: 5 });
    expect(shorter).toEqual({ clock: { remainingMs: 5000 }, fire: false });
    const whilePaused = tickClock(clock, { elapsedMs: 100, paused: true, seconds: 3 });
    expect(whilePaused).toEqual({ clock: { remainingMs: 3000 }, fire: false });
  });

  it('keeps what is left when the time grows or when less than the new time is left', () => {
    const { clock } = run(startClock(10), 8000, 10);
    expect(tickClock(clock, { elapsedMs: 0, paused: false, seconds: 60 }).clock.remainingMs).toBe(
      2000,
    );
    expect(tickClock(clock, { elapsedMs: 0, paused: false, seconds: 3 }).clock.remainingMs).toBe(
      2000,
    );
  });

  it('shows the whole seconds left, rounded up and at least 1', () => {
    expect(clockSeconds({ remainingMs: 10_000 })).toBe(10);
    expect(clockSeconds({ remainingMs: 9001 })).toBe(10);
    expect(clockSeconds({ remainingMs: 20 })).toBe(1);
    expect(clockSeconds({ remainingMs: 0 })).toBe(1);
  });
});

describe('scrollAdvance', () => {
  function scrolled(speed: number, frameRate: number, seconds: number): number {
    let total = 0;
    let remainder = 0;
    for (let frame = 0; frame < frameRate * seconds; frame += 1) {
      const step = scrollAdvance({ speed, elapsedMs: 1000 / frameRate, remainder });
      expect(Number.isInteger(step.pixels)).toBe(true);
      total += step.pixels;
      remainder = step.remainder;
    }
    return total;
  }

  it.each([60, 144])('loses nothing at 20 px/s and %s frames a second', (frameRate) => {
    expect(Math.abs(scrolled(20, frameRate, 60) - 1200)).toBeLessThanOrEqual(1);
  });

  it.each([60, 144])('loses nothing at 500 px/s and %s frames a second', (frameRate) => {
    expect(Math.abs(scrolled(500, frameRate, 10) - 5000)).toBeLessThanOrEqual(1);
  });

  it('does not jump after a sleeping tab', () => {
    expect(scrollAdvance({ speed: 500, elapsedMs: 30_000, remainder: 0 }).pixels).toBe(125);
  });
});

/** A frame later than this comes from a tab that was asleep: it must not jump ahead. */
const MAX_FRAME_MS = 250;

export interface TurnClock {
  readonly remainingMs: number;
}

function frameMs(elapsedMs: number): number {
  return elapsedMs > 0 ? Math.min(MAX_FRAME_MS, elapsedMs) : 0;
}

export function startClock(seconds: number): TurnClock {
  return { remainingMs: seconds * 1000 };
}

/** Counts down to the next turn or step. `fire` starts the clock again. */
export function tickClock(
  clock: TurnClock,
  { elapsedMs, paused, seconds }: { elapsedMs: number; paused: boolean; seconds: number },
): { clock: TurnClock; fire: boolean } {
  // A shorter time chosen while running applies at once; a longer one, from the next wait.
  const left = Math.min(clock.remainingMs, seconds * 1000);
  const remainingMs = paused ? left : left - frameMs(elapsedMs);
  if (!paused && remainingMs <= 0) return { clock: startClock(seconds), fire: true };
  return { clock: { remainingMs }, fire: false };
}

export function clockSeconds(clock: TurnClock): number {
  return Math.max(1, Math.ceil(clock.remainingMs / 1000));
}

/**
 * Whole pixels to scroll in this frame. The fraction left goes in `remainder` to the next one, so
 * that slow speeds, less than a pixel a frame, lose nothing.
 */
export function scrollAdvance({
  speed,
  elapsedMs,
  remainder,
}: {
  speed: number;
  elapsedMs: number;
  remainder: number;
}): { pixels: number; remainder: number } {
  const distance = remainder + (speed * frameMs(elapsedMs)) / 1000;
  const pixels = Math.floor(distance);
  return { pixels, remainder: distance - pixels };
}

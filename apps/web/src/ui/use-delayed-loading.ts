import { useEffect, useLayoutEffect, useState } from 'react';

const SHOW_DELAY_MS = 200;
const MINIMUM_VISIBLE_MS = 300;

/** `holding`: shown, inside the minimum time. `held`: minimum served, waiting for the load. */
type Phase = 'hidden' | 'holding' | 'held';

/**
 * Whether to show a loading state: only after 200 ms of loading, and then for at least 300 ms.
 * Keep showing the skeleton while this is true, even if the data already arrived.
 */
export function useDelayedLoading(isLoading: boolean): boolean {
  const [phase, setPhase] = useState<Phase>('hidden');
  const waiting = phase === 'hidden' && isLoading;

  // Layout effect so the timer is cancelled before paint once the data is on screen, never firing
  // in the gap before a passive effect cleanup and replacing a finished list with a skeleton.
  useLayoutEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setPhase('holding'), SHOW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [waiting]);

  useEffect(() => {
    if (phase !== 'holding') return;
    const timer = window.setTimeout(() => setPhase('held'), MINIMUM_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Adjusted while rendering, so a reload right after waits the delay again.
  if (phase === 'held' && !isLoading) {
    setPhase('hidden');
  }

  return phase === 'holding' || (phase === 'held' && isLoading);
}

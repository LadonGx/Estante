import { useEffect, useState } from 'react';

const TICK_MS = 60_000;

/** Current time, refreshed every 60 s so relative times and day groups stay current. */
export function useNow(): Date {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(interval);
  }, []);

  return now;
}

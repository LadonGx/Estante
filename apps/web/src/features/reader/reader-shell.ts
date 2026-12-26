/** What a reader engine tells the route that mounted it. */
import { createContext, useContext, useEffect } from 'react';

export interface ReaderShell {
  /** The wait is over: the first content, or an error, is on screen. */
  settled(): void;
  /** Mounts the reader again, for "Tentar de novo" on a whole file. */
  retry(): void;
}

const NONE: ReaderShell = { settled: () => undefined, retry: () => undefined };

export const ReaderShellContext = createContext<ReaderShell>(NONE);

export function useReaderShell(): ReaderShell {
  return useContext(ReaderShellContext);
}

/** Ends the route's loading screen once `done` turns true. */
export function useReaderSettled(done: boolean): void {
  const { settled } = useReaderShell();
  useEffect(() => {
    if (done) settled();
  }, [done, settled]);
}

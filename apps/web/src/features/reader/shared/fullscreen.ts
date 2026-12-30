import { useEffect, useState } from 'react';

/** Fullscreen API on the document; a refusal (no user gesture, policy) is swallowed. */
export function toggleDocumentFullscreen(): void {
  if (!document.fullscreenEnabled) return;
  void (async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // Not allowed right now: the reader just stays as it is.
    }
  })();
}

export function useIsFullscreen(): boolean {
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const sync = (): void => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  return isFullscreen;
}

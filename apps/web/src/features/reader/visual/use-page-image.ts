import { useEffect, useState } from 'react';
import { isAbortError } from './use-cbz-document';
import type { PageImageState, PageSource } from './types';

const IDLE: PageImageState = { url: null, failed: false, crop: null };

interface Settled extends Omit<PageImageState, 'crop'> {
  /** What this result was produced for: anything else is stale. */
  source: PageSource;
  pageIndex: number;
}

/**
 * Object URL of one page while `enabled` (the page is inside the window). Extraction is aborted and
 * the URL revoked when `enabled` turns false, when the page or source changes and on unmount; an
 * aborted page never gets an object URL. A failed load (not an abort) → `{ url: null, failed: true }`.
 * A new `attempt` loads this page again.
 */
export function usePageImage(
  source: PageSource | null,
  pageIndex: number,
  enabled: boolean,
  attempt = 0,
  /** `Cortar bordas`: finds `crop` for this page. Never changes the URL. */
  cropBorders = false,
): PageImageState {
  // The detection arrives with the crop worker; the views already pass the option.
  void cropBorders;
  const [settled, setSettled] = useState<Settled | null>(null);

  useEffect(() => {
    if (!source || !enabled) return undefined;

    const controller = new AbortController();
    let objectUrl: string | null = null;

    source.load(pageIndex, controller.signal).then(
      (blob) => {
        if (controller.signal.aborted) return;
        try {
          objectUrl = URL.createObjectURL(blob);
        } catch {
          setSettled({ source, pageIndex, url: null, failed: true });
          return;
        }
        setSettled({ source, pageIndex, url: objectUrl, failed: false });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        setSettled({ source, pageIndex, url: null, failed: true });
      },
    );

    return () => {
      controller.abort();
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
      // Drop the result so a later re-enable never shows the revoked URL.
      setSettled(null);
    };
  }, [source, pageIndex, enabled, attempt]);

  if (!enabled || !source || !settled) return IDLE;
  if (settled.source !== source || settled.pageIndex !== pageIndex) return IDLE;
  return { url: settled.url, failed: settled.failed, crop: null };
}

import { useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { CropServiceContext } from './crop-service';
import { isAbortError } from './use-cbz-document';
import type { PageImageState, PageSource } from './types';

const IDLE: PageImageState = { url: null, failed: false, crop: null };

interface Settled extends Omit<PageImageState, 'crop'> {
  /** What this result was produced for: anything else is stale. */
  source: PageSource;
  pageIndex: number;
  /** The bytes behind `url`, for the crop: the page is not extracted again for it. */
  blob: Blob | null;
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
  const [settled, setSettled] = useState<Settled | null>(null);
  const service = useContext(CropServiceContext);

  useEffect(() => {
    if (!source || !enabled) return undefined;

    const controller = new AbortController();
    let objectUrl: string | null = null;
    const failed = { source, pageIndex, url: null, failed: true, blob: null };

    source.load(pageIndex, controller.signal).then(
      (blob) => {
        if (controller.signal.aborted) return;
        try {
          objectUrl = URL.createObjectURL(blob);
        } catch {
          setSettled(failed);
          return;
        }
        setSettled({ source, pageIndex, url: objectUrl, failed: false, blob });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        setSettled(failed);
      },
    );

    return () => {
      controller.abort();
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
      // Drop the result so a later re-enable never shows the revoked URL.
      setSettled(null);
    };
  }, [source, pageIndex, enabled, attempt]);

  const current =
    enabled && source && settled?.source === source && settled.pageIndex === pageIndex
      ? settled
      : null;
  const blob = current?.blob ?? null;

  /** Asks for the crop of the page on screen and renders again when it arrives. */
  const askForCrop = useCallback(
    (onAnswer: () => void) => {
      if (!cropBorders || service === null || blob === null) return () => undefined;
      return service.request(pageIndex, blob, onAnswer);
    },
    [cropBorders, service, blob, pageIndex],
  );
  // Read while rendering: a page cropped once comes out cropped from its first frame.
  const crop = useSyncExternalStore(askForCrop, () =>
    cropBorders ? (service?.peek(pageIndex) ?? null) : null,
  );

  if (current === null) return IDLE;
  return { url: current.url, failed: current.failed, crop };
}

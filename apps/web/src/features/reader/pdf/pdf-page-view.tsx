import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  AnnotationMode,
  setLayerDimensions,
  TextLayer,
  type PageViewport,
  type PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import { READER_LABELS } from '../../../constants/labels';
import { PageFailed } from '../reader-error';
import styles from './pdf-page-view.module.css';
import { canvasSize } from './render-size';
import type { CssSize, PdfPageSize } from './types';

export interface PdfPageViewProps {
  pageNumber: number;
  numPages: number;
  getPage(pageNumber: number): Promise<PDFPageProxy>;
  /** Box size (CSS px) shown until the page is loaded. */
  estimatedSize: CssSize;
  /** getViewport scale for a page whose scale-1 width is `widthAt1` (zoom applied by the list). */
  scaleFor(widthAt1: number): number;
  /** Called once per loaded page with its real scale-1 size. */
  onPageSize(pageNumber: number, sizeAt1: PdfPageSize): void;
  /** "Pular página" of a page that did not open. */
  onSkip(pageNumber: number): void;
}

interface LoadedPage {
  pageNumber: number;
  page: PDFPageProxy;
  sizeAt1: PdfPageSize;
}

/** A cancelled render or text layer is expected (scale change, unmount), never an error. */
function isCancellation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    ((error as { name: unknown }).name === 'RenderingCancelledException' ||
      (error as { name: unknown }).name === 'AbortException')
  );
}

function swallow(): void {
  // Errors after cancellation or unmount are ignored on purpose.
}

export function PdfPageView({
  pageNumber,
  numPages,
  getPage,
  estimatedSize,
  scaleFor,
  onPageSize,
  onSkip,
}: PdfPageViewProps): ReactElement {
  const [loaded, setLoaded] = useState<LoadedPage | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // "Tentar de novo" loads and renders this page again.
  const [attempt, setAttempt] = useState(0);
  // The viewport whose render failed: a new viewport (zoom change) is a fresh attempt.
  const [failedViewport, setFailedViewport] = useState<PageViewport | null>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);

  const onPageSizeRef = useRef(onPageSize);
  useEffect(() => {
    onPageSizeRef.current = onPageSize;
  }, [onPageSize]);

  useEffect(() => {
    let cancelled = false;
    getPage(pageNumber).then(
      (page) => {
        if (cancelled) return;
        const { width, height } = page.getViewport({ scale: 1 });
        const sizeAt1 = { width, height };
        setLoaded({ pageNumber, page, sizeAt1 });
        onPageSizeRef.current(pageNumber, sizeAt1);
      },
      () => {
        if (!cancelled) setLoadFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [getPage, pageNumber, attempt]);

  const current = loaded !== null && loaded.pageNumber === pageNumber ? loaded : null;
  const scale = current !== null ? scaleFor(current.sizeAt1.width) : null;
  const viewport = useMemo(
    () => (current !== null && scale !== null ? current.page.getViewport({ scale }) : null),
    [current, scale],
  );

  const page = current?.page ?? null;
  useEffect(() => {
    const canvasHost = canvasHostRef.current;
    const textHost = textLayerRef.current;
    if (page === null || viewport === null || canvasHost === null || textHost === null) return;

    let disposed = false;
    const canvas = document.createElement('canvas');
    const size = canvasSize(viewport, window.devicePixelRatio);
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    canvasHost.append(canvas);

    // `viewport.scale` is the raw scale; the canvas box is sized with `scale × userUnit` (/UserUnit).
    textHost.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit));

    const renderTask = page.render({
      canvas,
      viewport,
      annotationMode: AnnotationMode.DISABLE,
      transform: size.dpr !== 1 ? [size.dpr, 0, 0, size.dpr, 0, 0] : undefined,
    });
    renderTask.promise.then(undefined, (error: unknown) => {
      if (disposed || isCancellation(error)) return;
      setFailedViewport(viewport);
    });

    const textLayer = new TextLayer({
      textContentSource: page.streamTextContent(),
      container: textHost,
      viewport,
    });
    setLayerDimensions(textHost, viewport);
    // A text layer that fails to build leaves the page readable, just not selectable.
    textLayer.render().then(undefined, swallow);

    return () => {
      disposed = true;
      try {
        renderTask.cancel();
      } catch {
        swallow();
      }
      try {
        textLayer.cancel();
      } catch {
        swallow();
      }
      canvas.width = 0;
      canvas.height = 0;
      canvas.remove();
      textHost.replaceChildren();
      page.cleanup();
    };
  }, [page, viewport]);

  const failed = loadFailed || (viewport !== null && failedViewport === viewport);
  const boxSize = viewport ?? estimatedSize;

  const retry = (): void => {
    setLoadFailed(false);
    setFailedViewport(null);
    setAttempt((current) => current + 1);
  };

  return (
    <div
      role="group"
      aria-label={READER_LABELS.pageAlt(pageNumber, numPages)}
      className={styles.page}
      style={{ width: boxSize.width, height: boxSize.height }}
    >
      <div ref={canvasHostRef} className={styles.canvasHost} />
      <div ref={textLayerRef} className={styles.textLayer} />
      {failed ? (
        <div className={styles.failed}>
          <PageFailed pageNumber={pageNumber} onRetry={retry} onSkip={() => onSkip(pageNumber)} />
        </div>
      ) : null}
    </div>
  );
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactElement } from 'react';
import { READER_LABELS } from '../../../constants/labels';
import { PageFailed } from '../reader-error';
import { useReaderSettled } from '../reader-shell';
import { mapSwipe, mapTap } from './input-map';
import type { InputContext, PageSource, ReaderAction, ReaderDirection, ReaderFit } from './types';
import { usePageImage } from './use-page-image';
import styles from './single-page-view.module.css';

export interface SinglePageViewProps {
  source: PageSource;
  total: number;
  pageIndex: number;
  fit: ReaderFit;
  direction: ReaderDirection;
  /** Width of the desktop drawer currently open (0 when closed); triggers synchronous re-anchoring. */
  drawerWidth?: number;
  onAction(action: Exclude<ReaderAction, null>): void;
}

/** Movement below this (px) is a tap, not a drag. */
const TAP_MAX_MOVEMENT = 10;
/** Minimum horizontal distance (px) of a touch swipe. */
const SWIPE_MIN_DISTANCE = 50;
/** Object URL window around the current page: previous 1, current, next 2. */
const WINDOW_OFFSETS = [-1, 0, 1, 2] as const;

interface PointerStart {
  pointerId: number;
  x: number;
  y: number;
  pointerType: string;
}

function pageWindow(pageIndex: number, total: number): number[] {
  const indices: number[] = [];
  for (const offset of WINDOW_OFFSETS) {
    const index = pageIndex + offset;
    if (index >= 0 && index < total) indices.push(index);
  }
  return indices;
}

function stageXRatio(stage: HTMLElement | null, clientX: number): number {
  if (stage === null) return 0.5;
  const rect = stage.getBoundingClientRect();
  if (rect.width <= 0) return 0.5;
  return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
}

function findVisibleImage(stage: HTMLElement | null): HTMLImageElement | null {
  if (!stage) return null;
  return stage.querySelector<HTMLImageElement>('img:not([hidden])');
}

interface MeasuredPage {
  /** From the top of the document. */
  top: number;
  height: number;
  scrollY: number;
  viewportHeight: number;
}

function measurePage(rect: DOMRect): MeasuredPage {
  return {
    top: rect.top + window.scrollY,
    height: rect.height,
    scrollY: window.scrollY,
    viewportHeight: window.innerHeight,
  };
}

interface PageImageProps {
  source: PageSource;
  pageIndex: number;
  total: number;
  fit: ReaderFit;
  visible: boolean;
  onSkip(): void;
  onImageLoad?: () => void;
}

function PageImage({
  source,
  pageIndex,
  total,
  fit,
  visible,
  onSkip,
  onImageLoad,
}: PageImageProps): ReactElement | null {
  const [attempt, setAttempt] = useState(0);
  const image = usePageImage(source, pageIndex, true, attempt);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const broken = image.failed || (image.url !== null && brokenUrl === image.url);
  useReaderSettled(visible && (broken || image.url !== null));

  if (broken) {
    return visible ? (
      <PageFailed
        pageNumber={pageIndex + 1}
        onRetry={() => setAttempt((current) => current + 1)}
        onSkip={onSkip}
      />
    ) : null;
  }
  if (image.url === null) return null;

  const className =
    fit === 'screen'
      ? `${styles.image} ${styles.screenImage}`
      : `${styles.image} ${styles.widthImage}`;

  return (
    <img
      src={image.url}
      alt={visible ? READER_LABELS.pageAlt(pageIndex + 1, total) : ''}
      hidden={!visible}
      aria-hidden={visible ? undefined : true}
      draggable={false}
      className={className}
      onLoad={visible ? onImageLoad : undefined}
      onError={() => setBrokenUrl(image.url)}
    />
  );
}

export function SinglePageView({
  source,
  total,
  pageIndex,
  fit,
  direction,
  drawerWidth = 0,
  onAction,
}: SinglePageViewProps): ReactElement {
  const stageRef = useRef<HTMLDivElement>(null);
  const pointerStartRef = useRef<PointerStart | null>(null);
  const anchorFractionRef = useRef<number | null>(null);
  /** Where the page image was when last measured: after a width change it can no longer be read. */
  const measuredRef = useRef<MeasuredPage | null>(null);
  const holdingAnchorRef = useRef<boolean>(false);
  const lastCodeScrollYRef = useRef<number | null>(null);
  const lastWidthRef = useRef<number>(0);
  const context: InputContext = { mode: 'single', direction };

  const captureFraction = useCallback((): void => {
    if (fit !== 'width') return;
    const stage = stageRef.current;
    const img = findVisibleImage(stage);
    if (!stage || !img) return;
    const rect = img.getBoundingClientRect();
    if (!(rect.height > 0)) return;
    if (stage.clientWidth > 0) lastWidthRef.current = stage.clientWidth;
    measuredRef.current = measurePage(rect);
    anchorFractionRef.current = (window.innerHeight / 2 - rect.top) / rect.height;
  }, [fit]);

  /**
   * Called when the width changed: puts in the anchor what was at the middle of the window right
   * before it, unless the anchor is being held and the person has not scrolled since.
   */
  const renewAnchorForWidthChange = useCallback((): void => {
    const measured = measuredRef.current;
    if (anchorFractionRef.current === null || measured === null) return;
    const scrollY = window.scrollY;
    // A page that got shorter may already have pushed the scroll up to its end.
    const clamped =
      scrollY < measured.scrollY &&
      scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
    const scrolled = !clamped && Math.abs(scrollY - measured.scrollY) > 2;
    if (holdingAnchorRef.current && !scrolled) return;
    const middle = (clamped ? measured.scrollY : scrollY) + measured.viewportHeight / 2;
    anchorFractionRef.current = (middle - measured.top) / measured.height;
  }, []);

  const applyAnchor = useCallback((): void => {
    if (fit !== 'width') return;
    const fraction = anchorFractionRef.current;
    if (fraction === null) return;
    const img = findVisibleImage(stageRef.current);
    if (!img) return;
    const rect = img.getBoundingClientRect();
    if (!(rect.height > 0)) return;
    const imgTop = rect.top + window.scrollY;
    const targetY = Math.max(0, imgTop + fraction * rect.height - window.innerHeight / 2);
    window.scrollTo({ top: targetY, behavior: 'instant' as ScrollBehavior });
    lastCodeScrollYRef.current = window.scrollY;
    measuredRef.current = measurePage(img.getBoundingClientRect());
  }, [fit]);

  useEffect(() => {
    anchorFractionRef.current = null;
    measuredRef.current = null;
    holdingAnchorRef.current = false;
    lastCodeScrollYRef.current = null;
    window.scrollTo(0, 0);
  }, [pageIndex]);

  useEffect(() => {
    if (fit !== 'width') {
      anchorFractionRef.current = null;
      measuredRef.current = null;
      holdingAnchorRef.current = false;
      lastCodeScrollYRef.current = null;
    }
  }, [fit]);

  // Preserve the vertical fraction at the middle of the window across width changes only
  // (drawer open/close, horizontal resize, orientation); height-only changes (e.g. mobile address
  // bar while scrolling) never re-anchor or fight the user's scroll.
  useLayoutEffect(() => {
    if (fit !== 'width') return;
    const stage = stageRef.current;
    if (!stage) return;

    const currentWidth = stage.clientWidth;
    if (lastWidthRef.current > 0 && currentWidth > 0 && currentWidth !== lastWidthRef.current) {
      if (anchorFractionRef.current !== null) {
        renewAnchorForWidthChange();
        holdingAnchorRef.current = true;
        applyAnchor();
      }
    }
    if (currentWidth > 0) lastWidthRef.current = currentWidth;
  }, [fit, drawerWidth, applyAnchor, renewAnchorForWidthChange]);

  useEffect(() => {
    if (fit !== 'width') return;
    const stage = stageRef.current;
    if (!stage) return;

    // Intent alone (tap, wheel at a dead end, wheel inside a panel) never releases the anchor;
    // only a real scroll away from `lastCodeScrollYRef` replaces it.
    const onScroll = (): void => {
      const codeY = lastCodeScrollYRef.current;
      if (codeY !== null && Math.abs(window.scrollY - codeY) <= 2) {
        return;
      }
      // If width just changed before ResizeObserver ran, re-anchor instead of replacing.
      if (
        lastWidthRef.current > 0 &&
        stage.clientWidth > 0 &&
        stage.clientWidth !== lastWidthRef.current
      ) {
        lastWidthRef.current = stage.clientWidth;
        if (anchorFractionRef.current !== null) {
          renewAnchorForWidthChange();
          holdingAnchorRef.current = true;
          applyAnchor();
        }
        return;
      }
      holdingAnchorRef.current = false;
      lastCodeScrollYRef.current = null;
      captureFraction();
    };

    const handleResize = (): void => {
      const nextWidth = stage.clientWidth;
      if (!(nextWidth > 0)) return;
      if (nextWidth === lastWidthRef.current) {
        // Only the height changed: the page stays still, and its middle is now another point.
        const measured = measuredRef.current;
        if (measured !== null && measured.viewportHeight !== window.innerHeight) captureFraction();
        return;
      }
      const hadWidth = lastWidthRef.current > 0;
      lastWidthRef.current = nextWidth;
      if (hadWidth && anchorFractionRef.current !== null) {
        renewAnchorForWidthChange();
        holdingAnchorRef.current = true;
        applyAnchor();
      } else if (anchorFractionRef.current === null) {
        captureFraction();
      }
    };

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(handleResize);
      observer.observe(stage);
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', handleResize);
    };
  }, [fit, applyAnchor, captureFraction, renewAnchorForWidthChange]);

  const handleVisibleImageLoad = useCallback((): void => {
    if (fit !== 'width') return;
    if (holdingAnchorRef.current) {
      applyAnchor();
    } else {
      captureFraction();
    }
  }, [fit, applyAnchor, captureFraction]);

  const emit = (action: ReaderAction): void => {
    if (action !== null) onAction(action);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (pointerStartRef.current !== null) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointerStartRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      pointerType: event.pointerType,
    };
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const start = pointerStartRef.current;
    if (start === null || start.pointerId !== event.pointerId) return;
    pointerStartRef.current = null;

    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.hypot(deltaX, deltaY) < TAP_MAX_MOVEMENT) {
      emit(mapTap(stageXRatio(stageRef.current, event.clientX), context));
      return;
    }
    if (
      start.pointerType === 'touch' &&
      Math.abs(deltaX) >= SWIPE_MIN_DISTANCE &&
      Math.abs(deltaX) > Math.abs(deltaY)
    ) {
      emit(mapSwipe(deltaX, context));
    }
  };

  const handlePointerCancel = (): void => {
    pointerStartRef.current = null;
  };

  const stageClassName =
    fit === 'screen' ? `${styles.stage} ${styles.screen}` : `${styles.stage} ${styles.width}`;

  return (
    <div
      ref={stageRef}
      className={stageClassName}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      {pageWindow(pageIndex, total).map((index) => (
        <PageImage
          key={index}
          source={source}
          pageIndex={index}
          total={total}
          fit={fit}
          visible={index === pageIndex}
          onSkip={() => onAction('next')}
          onImageLoad={handleVisibleImageLoad}
        />
      ))}
    </div>
  );
}

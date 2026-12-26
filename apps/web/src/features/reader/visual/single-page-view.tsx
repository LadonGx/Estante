import { useEffect, useRef, useState } from 'react';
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

interface PageImageProps {
  source: PageSource;
  pageIndex: number;
  total: number;
  fit: ReaderFit;
  visible: boolean;
  onSkip(): void;
}

function PageImage({
  source,
  pageIndex,
  total,
  fit,
  visible,
  onSkip,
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
  onAction,
}: SinglePageViewProps): ReactElement {
  const stageRef = useRef<HTMLDivElement>(null);
  const pointerStartRef = useRef<PointerStart | null>(null);
  const context: InputContext = { mode: 'single', direction };

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pageIndex]);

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
        />
      ))}
    </div>
  );
}

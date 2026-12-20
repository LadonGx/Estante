import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent, ReactElement } from 'react';
import { READER_LABELS } from '../../../../constants/labels';
import styles from './page-slider.module.css';

export const MAX_SEGMENTED_PAGES = 40;
const PAGE_STEP = 10;

export interface PageSliderProps {
  pageIndex: number;
  total: number;
  onPageChange: (pageIndex: number) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function PageSlider({ pageIndex, total, onPageChange }: PageSliderProps): ReactElement {
  const sliderRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const safeTotal = Math.max(1, total);
  const safeIndex = clamp(pageIndex, 0, safeTotal - 1);
  const isSegmented = safeTotal <= MAX_SEGMENTED_PAGES;
  const valueText = READER_LABELS.pagePosition(safeIndex + 1, safeTotal);

  const thumbPercent =
    safeTotal <= 1
      ? 50
      : isSegmented
        ? ((safeIndex + 0.5) / safeTotal) * 100
        : (safeIndex / (safeTotal - 1)) * 100;

  const fillPercent = ((safeIndex + 1) / safeTotal) * 100;

  function pageFromClientY(clientY: number): number {
    const element = sliderRef.current;
    if (!element || safeTotal <= 1) return 0;
    const rect = element.getBoundingClientRect();
    if (rect.height <= 0) return safeIndex;
    const ratio = clamp((clientY - rect.top) / rect.height, 0, 1);
    return clamp(Math.round(ratio * (safeTotal - 1)), 0, safeTotal - 1);
  }

  function commitPage(nextIndex: number): void {
    const clamped = clamp(nextIndex, 0, safeTotal - 1);
    if (clamped !== safeIndex) {
      onPageChange(clamped);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowLeft':
        nextIndex = safeIndex - 1;
        break;
      case 'ArrowDown':
      case 'ArrowRight':
        nextIndex = safeIndex + 1;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = safeTotal - 1;
        break;
      case 'PageUp':
        nextIndex = safeIndex - PAGE_STEP;
        break;
      case 'PageDown':
        nextIndex = safeIndex + PAGE_STEP;
        break;
      default:
        return;
    }

    event.preventDefault();
    event.stopPropagation();
    commitPage(nextIndex);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return;
    event.stopPropagation();
    draggingRef.current = true;
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic pointer events in tests may not have an active pointer id.
      }
    }
    commitPage(pageFromClientY(event.clientY));
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    if (!draggingRef.current) return;
    event.stopPropagation();
    commitPage(pageFromClientY(event.clientY));
  }

  function endDrag(event: PointerEvent<HTMLDivElement>): void {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (
      typeof event.currentTarget.hasPointerCapture === 'function' &&
      event.currentTarget.hasPointerCapture(event.pointerId) &&
      typeof event.currentTarget.releasePointerCapture === 'function'
    ) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  return (
    <div className={styles.root} onClick={(event) => event.stopPropagation()}>
      <div
        ref={sliderRef}
        role="slider"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={READER_LABELS.pageSlider}
        aria-valuemin={1}
        aria-valuemax={safeTotal}
        aria-valuenow={safeIndex + 1}
        aria-valuetext={valueText}
        data-track-mode={isSegmented ? 'segmented' : 'continuous'}
        className={styles.slider}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {isSegmented ? (
          <div className={styles.segments} aria-hidden="true">
            {Array.from({ length: safeTotal }, (_, index) => {
              const filled = index <= safeIndex;
              const isCurrent = index === safeIndex;
              const classes = [
                styles.segment,
                filled ? styles.segmentFilled : '',
                isCurrent ? styles.segmentCurrent : '',
              ]
                .filter(Boolean)
                .join(' ');
              return <span key={index} className={classes} data-segment="true" />;
            })}
          </div>
        ) : (
          <div className={styles.continuousTrack} aria-hidden="true">
            <div className={styles.continuousFill} style={{ height: `${fillPercent}%` }} />
          </div>
        )}
      </div>

      <span className={styles.tooltip} style={{ top: `${thumbPercent}%` }} aria-hidden="true">
        {valueText}
      </span>
    </div>
  );
}

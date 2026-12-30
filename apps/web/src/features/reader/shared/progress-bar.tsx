import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent, ReactElement } from 'react';
import type { ProgressBarPosition } from '@estante/shared';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import {
  MAX_SEGMENTED_PAGES,
  clampLabel,
  isBarReversed,
  isVerticalBar,
  markCenter,
  pageAtOffset,
} from './bar-geometry';
import { barKeyTarget } from './bar-keys';
import {
  PROGRESS_BAR_HIT_SIZE,
  PROGRESS_BAR_LABEL_HEIGHT,
  PROGRESS_BAR_LABEL_MARGIN,
  PROGRESS_BAR_THICKNESS,
} from './use-reader-chrome';
import styles from './progress-bar.module.css';

interface CommonProps {
  /** Known position. The caller does not mount the bar while it is unknown. `hidden` draws nothing. */
  position: ProgressBarPosition;
  direction: 'ltr' | 'rtl';
  controlsVisible: boolean;
  /** Space, in px, the label must leave free at each end of a side bar (top row, tool row of the phone). */
  labelInsets?: { start: number; end: number };
  /** Keys do nothing during a drag, which may still be canceled. The visual reader turns pages. */
  keysOffInDrag?: boolean;
  onShowControls(): void;
}

type PagesProps = CommonProps & {
  kind?: 'pages';
  pageIndex: number;
  total: number;
  /** Called once, on release or on a key, and only when the page is another one. */
  onJump(pageIndex: number): void;
};

type ContinuousProps = CommonProps & {
  kind: 'continuous';
  /** 0 to 1. */
  fraction: number;
  /** Once on each release, and on a key unless already at that end. `by` tells which. */
  onJump(fraction: number, by: 'pointer' | 'key'): void;
};

export type ReaderProgressBarProps = PagesProps | ContinuousProps;

/** `draft` is a page index, or a fraction in the continuous kind. */
type ActiveGesture =
  { kind: 'scrub'; pointerId: number; draft: number } | { kind: 'reveal'; pointerId: number };

const BAR_SIZE_VARS = {
  '--progress-bar-thickness': `${PROGRESS_BAR_THICKNESS}px`,
  '--progress-bar-hit-size': `${PROGRESS_BAR_HIT_SIZE}px`,
  '--progress-bar-label-height': `${PROGRESS_BAR_LABEL_HEIGHT}px`,
} as CSSProperties;

function clampPage(pageIndex: number, total: number): number {
  const safeIndex = Number.isFinite(pageIndex) ? Math.floor(pageIndex) : 0;
  return Math.min(Math.max(0, total - 1), Math.max(0, safeIndex));
}

function clampFraction(fraction: number): number {
  return Number.isNaN(fraction) ? 0 : Math.min(1, Math.max(0, fraction));
}

/** The exact point of the bar. The last pixel of each end is that end: a pointer cannot go past it. */
function fractionAtOffset(offset: number, length: number, reversed: boolean): number {
  const along = offset <= 1 ? 0 : offset >= length - 1 ? 1 : clampFraction(offset / length);
  return reversed ? 1 - along : along;
}

function capturePointer(element: HTMLDivElement, pointerId: number): void {
  if (typeof element.setPointerCapture !== 'function') return;
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Synthetic pointer events in tests may not have an active pointer id.
  }
}

function releasePointer(element: HTMLDivElement, pointerId: number): void {
  if (typeof element.releasePointerCapture !== 'function') return;
  const hasCapture =
    typeof element.hasPointerCapture === 'function' ? element.hasPointerCapture(pointerId) : false;
  if (!hasCapture) return;
  try {
    element.releasePointerCapture(pointerId);
  } catch {
    // Capture may already have been released by the browser.
  }
}

function measureAxis(
  element: HTMLElement,
  vertical: boolean,
  clientX: number,
  clientY: number,
): { offset: number; length: number } {
  const rect = element.getBoundingClientRect();
  return vertical
    ? { offset: clientY - rect.top, length: rect.height }
    : { offset: clientX - rect.left, length: rect.width };
}

function stopPropagation(event: MouseEvent<HTMLDivElement>): void {
  event.stopPropagation();
}

function preventContextMenu(event: MouseEvent<HTMLDivElement>): void {
  event.preventDefault();
  event.stopPropagation();
}

export function ReaderProgressBar(props: ReaderProgressBarProps): ReactElement | null {
  const { position, direction, controlsVisible, labelInsets, onShowControls } = props;
  const sliderRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const gestureRef = useRef<ActiveGesture | null>(null);

  const [draft, setDraft] = useState<number | null>(null);
  const [measurements, setMeasurements] = useState<{ barLength: number; labelSize: number }>({
    barLength: 0,
    labelSize: 0,
  });

  const vertical = isVerticalBar(position);
  const reversed = isBarReversed(position, direction);
  const continuous = props.kind === 'continuous';
  const total = props.kind === 'continuous' ? 1 : props.total;
  const safeTotal = total > 0 && Number.isFinite(total) ? Math.floor(total) : 1;
  const safePageIndex = props.kind === 'continuous' ? 0 : clampPage(props.pageIndex, safeTotal);
  const displayIndex = draft !== null ? clampPage(draft, safeTotal) : safePageIndex;
  const fraction = props.kind === 'continuous' ? clampFraction(props.fraction) : 0;
  const displayFraction = draft !== null ? clampFraction(draft) : fraction;
  const percent = Math.round(displayFraction * 100);
  const isSegmented = !continuous && safeTotal <= MAX_SEGMENTED_PAGES;
  const labelText = continuous
    ? READER_CONTROLS_LABELS.bookPercent(percent)
    : READER_CONTROLS_LABELS.pageOf(displayIndex + 1, safeTotal);

  function valueAt(offset: number, length: number): number {
    return continuous
      ? fractionAtOffset(offset, length, reversed)
      : pageAtOffset({ offset, length, total: safeTotal, reversed });
  }

  // Drop any in-flight gesture if the bar moves, hides or unmounts mid-drag.
  useLayoutEffect(() => {
    const slider = sliderRef.current;
    return () => {
      const gesture = gestureRef.current;
      gestureRef.current = null;
      if (gesture !== null && slider !== null) {
        releasePointer(slider, gesture.pointerId);
      }
      setDraft(null);
    };
  }, [position]);

  // Measure the bar and label from our own DOM nodes so the label stays inside the reading area.
  useLayoutEffect(() => {
    if (position === 'hidden') return;
    const slider = sliderRef.current;
    if (slider === null) return;

    function measure(): void {
      const sliderEl = sliderRef.current;
      if (sliderEl === null) return;
      const sliderRect = sliderEl.getBoundingClientRect();
      const nextBarLength = vertical ? sliderRect.height : sliderRect.width;
      const labelEl = labelRef.current;
      const labelRect = labelEl ? labelEl.getBoundingClientRect() : null;
      const nextLabelSize = labelRect ? (vertical ? labelRect.height : labelRect.width) : 0;

      setMeasurements((current) =>
        current.barLength === nextBarLength && current.labelSize === nextLabelSize
          ? current
          : { barLength: nextBarLength, labelSize: nextLabelSize },
      );
    }

    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(slider);
    if (labelRef.current !== null) {
      observer.observe(labelRef.current);
    }
    return () => observer.disconnect();
  }, [position, vertical, controlsVisible, labelText]);

  if (position === 'hidden') return null;

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    event.stopPropagation();
    if (event.isPrimary === false || event.button !== 0 || gestureRef.current !== null) return;

    const isTouchOrPen = event.pointerType === 'touch' || event.pointerType === 'pen';
    if (!controlsVisible && isTouchOrPen) {
      gestureRef.current = { kind: 'reveal', pointerId: event.pointerId };
      capturePointer(event.currentTarget, event.pointerId);
      return;
    }

    const { offset, length } = measureAxis(
      event.currentTarget,
      vertical,
      event.clientX,
      event.clientY,
    );
    // An unmeasurable bar must never jump: pageAtOffset returns page 0 when length is 0.
    if (!(length > 0)) return;

    const next = valueAt(offset, length);
    gestureRef.current = { kind: 'scrub', pointerId: event.pointerId, draft: next };
    capturePointer(event.currentTarget, event.pointerId);
    setDraft(next);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    event.stopPropagation();
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId || gesture.kind !== 'scrub') {
      return;
    }

    const { offset, length } = measureAxis(
      event.currentTarget,
      vertical,
      event.clientX,
      event.clientY,
    );
    if (!(length > 0)) return;

    const next = valueAt(offset, length);
    gesture.draft = next;
    setDraft(next);
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>): void {
    event.stopPropagation();
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) return;

    gestureRef.current = null;
    setDraft(null);
    releasePointer(event.currentTarget, event.pointerId);

    if (gesture.kind === 'reveal') {
      onShowControls();
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const length = vertical ? rect.height : rect.width;
    if (!(length > 0)) return;

    if (props.kind === 'continuous') {
      props.onJump(clampFraction(gesture.draft), 'pointer');
      return;
    }

    const targetPage = clampPage(gesture.draft, safeTotal);
    if (targetPage !== safePageIndex) {
      props.onJump(targetPage);
    }
  }

  function handlePointerCancel(event: PointerEvent<HTMLDivElement>): void {
    event.stopPropagation();
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) return;

    gestureRef.current = null;
    setDraft(null);
    releasePointer(event.currentTarget, event.pointerId);
  }

  function handleLostPointerCapture(event: PointerEvent<HTMLDivElement>): void {
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) return;

    gestureRef.current = null;
    setDraft(null);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.ctrlKey || event.altKey || event.metaKey) return;

    // The continuous bar is a bar of 101 stops, one per percent.
    const target = barKeyTarget({
      key: event.key,
      position,
      direction,
      pageIndex: continuous ? Math.round(fraction * 100) : safePageIndex,
      total: continuous ? 101 : safeTotal,
    });
    if (target === null) return;

    event.preventDefault();
    event.stopPropagation();
    if (props.keysOffInDrag && gestureRef.current !== null) return;
    if (props.kind === 'continuous') {
      const atEnd = (target === 0 && fraction === 0) || (target === 100 && fraction === 1);
      if (!atEnd) props.onJump(target / 100, 'key');
    } else if (target !== safePageIndex) {
      props.onJump(target);
    }
  }

  const startInset = vertical ? Math.max(0, labelInsets?.start ?? 0) : 0;
  const endInset = vertical ? Math.max(0, labelInsets?.end ?? 0) : 0;
  const labelStyle: CSSProperties = (() => {
    if (measurements.barLength > 0) {
      const center = continuous
        ? (reversed ? 1 - displayFraction : displayFraction) * measurements.barLength
        : markCenter({
            pageIndex: displayIndex,
            length: measurements.barLength,
            total: safeTotal,
            reversed,
          });
      const start = clampLabel({
        center,
        size: measurements.labelSize,
        min: PROGRESS_BAR_LABEL_MARGIN + startInset,
        max: measurements.barLength - PROGRESS_BAR_LABEL_MARGIN - endInset,
      });
      return vertical ? { top: `${start}px` } : { left: `${start}px` };
    }
    const fallbackStart = PROGRESS_BAR_LABEL_MARGIN + startInset;
    return vertical ? { top: `${fallbackStart}px` } : { left: `${fallbackStart}px` };
  })();

  const continuousRatio = continuous
    ? displayFraction
    : safeTotal > 1
      ? displayIndex / (safeTotal - 1)
      : 1;
  const continuousFillPercent = continuousRatio * 100;
  const continuousMarkPercent = (reversed ? 1 - continuousRatio : continuousRatio) * 100;

  return (
    <div
      className={styles.root}
      style={BAR_SIZE_VARS}
      data-position={position}
      data-reversed={reversed ? 'true' : undefined}
      data-dragging={draft !== null ? 'true' : undefined}
    >
      <div
        ref={sliderRef}
        role="slider"
        tabIndex={0}
        aria-label={continuous ? READER_CONTROLS_LABELS.bookBar : READER_CONTROLS_LABELS.pageBar}
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        aria-valuemin={continuous ? 0 : 1}
        aria-valuemax={continuous ? 100 : safeTotal}
        aria-valuenow={continuous ? percent : displayIndex + 1}
        aria-valuetext={
          continuous
            ? READER_CONTROLS_LABELS.bookAnnouncement(percent)
            : READER_CONTROLS_LABELS.pageAnnouncement(displayIndex + 1, safeTotal)
        }
        data-track-mode={isSegmented ? 'segmented' : 'continuous'}
        className={styles.hitArea}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostPointerCapture}
        onClick={stopPropagation}
        onContextMenu={preventContextMenu}
      >
        <div className={styles.track} aria-hidden="true">
          {isSegmented ? (
            <div className={styles.segments}>
              {Array.from({ length: safeTotal }, (_, index) => {
                const isCurrent = index === displayIndex;
                const isRead = index < displayIndex;
                const className = [
                  styles.segment,
                  isRead ? styles.segmentRead : '',
                  isCurrent ? styles.segmentCurrent : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <span
                    key={index}
                    className={className}
                    data-segment="true"
                    data-current={isCurrent ? 'true' : undefined}
                  />
                );
              })}
            </div>
          ) : (
            <div className={styles.continuous}>
              <div
                className={styles.continuousFill}
                style={
                  vertical
                    ? { height: `${continuousFillPercent}%` }
                    : { width: `${continuousFillPercent}%` }
                }
              />
              <span
                className={styles.continuousMark}
                data-mark="true"
                style={
                  vertical
                    ? {
                        top: `clamp(0px, calc(${continuousMarkPercent}% - 6px), calc(100% - 12px))`,
                      }
                    : {
                        left: `clamp(0px, calc(${continuousMarkPercent}% - 6px), calc(100% - 12px))`,
                      }
                }
              />
            </div>
          )}
        </div>
      </div>

      {controlsVisible ? (
        <span ref={labelRef} className={styles.label} style={labelStyle} aria-hidden="true">
          {labelText}
        </span>
      ) : null}
    </div>
  );
}

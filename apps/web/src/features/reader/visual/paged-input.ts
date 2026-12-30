// Taps, swipes, the mouse drag of a page wider than the area, and the zoom gestures.
import { useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { mapSwipe, mapTap } from './input-map';
import type { InputContext, ReaderAction, ReaderDirection } from './types';
import { useZoomGestures } from './use-zoom-gestures';

/** Movement below this (px) is a tap, not a drag. */
const TAP_MAX_MOVEMENT = 10;
/** Minimum horizontal distance (px) of a touch swipe. */
const SWIPE_MIN_DISTANCE = 50;

interface PointerStart {
  pointerId: number;
  x: number;
  y: number;
  pointerType: string;
  scrollLeft: number;
  scrollY: number;
  /** Went past the tap distance while dragging the page. */
  dragged: boolean;
  /** A second finger arrived: this pointer does nothing more. */
  pinched: boolean;
}

function stageXRatio(stage: HTMLElement | null, clientX: number): number {
  if (stage === null) return 0.5;
  const rect = stage.getBoundingClientRect();
  if (rect.width <= 0) return 0.5;
  return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
}

export interface PagedInputOptions {
  stageRef: RefObject<HTMLDivElement | null>;
  direction: ReaderDirection;
  zoom: number;
  onZoomChange(zoom: number): void;
  /** Where a zoom gesture is, before `onZoomChange`. */
  onZoomPoint(point: { x: number; y: number }): void;
  swipeToTurn: boolean;
  /** The page is wider than the area: drags move it and swipes turn nothing. */
  wide: boolean;
  onAction(action: Exclude<ReaderAction, null>): void;
}

export interface PagedPointerHandlers {
  onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void;
  onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void;
  onPointerUp(event: ReactPointerEvent<HTMLDivElement>): void;
  onPointerCancel(): void;
}

export function usePagedInput({
  stageRef,
  direction,
  zoom,
  onZoomChange,
  onZoomPoint,
  swipeToTurn,
  wide,
  onAction,
}: PagedInputOptions): PagedPointerHandlers {
  const startRef = useRef<PointerStart | null>(null);
  const context: InputContext = { mode: 'single', direction };
  const gestures = useZoomGestures({
    areaRef: stageRef,
    zoom,
    onZoom: (next, point) => {
      onZoomPoint(point);
      onZoomChange(next);
    },
  });

  const emit = (action: ReaderAction): void => {
    if (action !== null) onAction(action);
  };

  return {
    onPointerDown(event) {
      // Another finger is ignored; the same pointer again means its `up` never arrived.
      const current = startRef.current;
      if (current !== null && current.pointerId !== event.pointerId) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      startRef.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        pointerType: event.pointerType,
        scrollLeft: stageRef.current?.scrollLeft ?? 0,
        scrollY: window.scrollY,
        dragged: false,
        pinched: false,
      };
    },

    onPointerMove(event) {
      const start = startRef.current;
      if (start === null || start.pointerId !== event.pointerId) return;
      if (gestures.isPinching()) start.pinched = true;
      // A finger scrolls the page by itself.
      if (start.pinched || start.pointerType !== 'mouse' || !wide) return;
      const deltaX = event.clientX - start.x;
      const deltaY = event.clientY - start.y;
      if (!start.dragged) {
        if (Math.hypot(deltaX, deltaY) < TAP_MAX_MOVEMENT) return;
        start.dragged = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
      const stage = stageRef.current;
      if (stage !== null) stage.scrollLeft = start.scrollLeft - deltaX;
      window.scrollTo({ top: start.scrollY - deltaY, behavior: 'instant' });
    },

    onPointerUp(event) {
      const start = startRef.current;
      if (start === null || start.pointerId !== event.pointerId) return;
      startRef.current = null;
      if (start.dragged || start.pinched || gestures.isPinching()) return;

      const deltaX = event.clientX - start.x;
      const deltaY = event.clientY - start.y;
      if (Math.hypot(deltaX, deltaY) < TAP_MAX_MOVEMENT) {
        emit(mapTap(stageXRatio(stageRef.current, event.clientX), context));
        return;
      }
      if (
        swipeToTurn &&
        !wide &&
        start.pointerType === 'touch' &&
        Math.abs(deltaX) >= SWIPE_MIN_DISTANCE &&
        Math.abs(deltaX) > Math.abs(deltaY)
      ) {
        emit(mapSwipe(deltaX, context));
      }
    },

    onPointerCancel() {
      startRef.current = null;
    },
  };
}

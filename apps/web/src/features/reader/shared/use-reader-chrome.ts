import { useLayoutEffect } from 'react';
import type { ProgressBarPosition } from '@estante/shared';
import type { ReaderLayout } from '../../../app/use-media-query';

/** Visual thickness of the progress bar track, in px. */
export const PROGRESS_BAR_THICKNESS = 8;

/** Minimum pointer hit-area thickness of the progress bar, in px. */
export const PROGRESS_BAR_HIT_SIZE = 24;

/** Nominal height of the floating page label pill, in px. */
export const PROGRESS_BAR_LABEL_HEIGHT = 24;

/** Extra clearance above the bottom bar and its label, in px. */
export const PROGRESS_BAR_BOTTOM_GAP = 12;

/**
 * Total space (excluding device safe area) reserved at the bottom when the bar is at the bottom:
 * hit area + label + 12 px.
 */
export const PROGRESS_BAR_BOTTOM_INSET =
  PROGRESS_BAR_HIT_SIZE + PROGRESS_BAR_LABEL_HEIGHT + PROGRESS_BAR_BOTTOM_GAP;

/** Margin kept by the floating label from the ends of the reading area, in px. */
export const PROGRESS_BAR_LABEL_MARGIN = 8;

/** Height of the standing-phone tool row, in px. */
export const PHONE_TOOL_ROW_HEIGHT = 52;

/** Gap between the bottom inset (or safe area) and the standing-phone tool row, in px. */
export const PHONE_TOOL_ROW_GAP = 12;

/** Width of the vertical tool rail, in px. */
export const TOOL_RAIL_WIDTH = 52;

/** Distance from the reading-area edge to the vertical tool rail, in px. */
export const TOOL_RAIL_EDGE_GAP = 28;

export const READER_BOTTOM_INSET_VAR = '--reader-bottom-inset';
export const READER_DRAWER_WIDTH_VAR = '--reader-drawer-width';
export const READER_CONTROLS_ATTR = 'data-reader-controls';
export const READER_RAIL_ATTR = 'data-reader-rail';

export interface ReaderChrome {
  layout: ReaderLayout;
  bar: ProgressBarPosition | null;
  railSide: 'left' | 'right';
  /** Width of the drawer open now, in px; 0 without it. */
  drawerWidth: number;
}

/** CSS value for `--reader-bottom-inset`. */
export function readerBottomInsetValue(bar: ProgressBarPosition | null): string {
  return bar === 'bottom'
    ? `calc(${PROGRESS_BAR_BOTTOM_INSET}px + env(safe-area-inset-bottom, 0px))`
    : '0px';
}

/** Publishes on the document root, in a layout effect, and removes everything on unmount. */
export function useReaderChrome(chrome: ReaderChrome): void {
  const { layout, bar, railSide, drawerWidth } = chrome;

  useLayoutEffect(() => {
    const root = document.documentElement;
    const safeDrawerWidth = Number.isFinite(drawerWidth) ? Math.max(0, drawerWidth) : 0;

    root.style.setProperty(READER_BOTTOM_INSET_VAR, readerBottomInsetValue(bar));
    root.style.setProperty(READER_DRAWER_WIDTH_VAR, `${safeDrawerWidth}px`);
    root.setAttribute(READER_CONTROLS_ATTR, layout);
    root.setAttribute(READER_RAIL_ATTR, railSide);
  }, [layout, bar, railSide, drawerWidth]);

  useLayoutEffect(() => {
    return () => {
      const root = document.documentElement;
      root.style.removeProperty(READER_BOTTOM_INSET_VAR);
      root.style.removeProperty(READER_DRAWER_WIDTH_VAR);
      root.removeAttribute(READER_CONTROLS_ATTR);
      root.removeAttribute(READER_RAIL_ATTR);
    };
  }, []);
}

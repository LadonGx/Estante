import { useEffect, useState } from 'react';
import type { ProgressBarPosition } from '@estante/shared';
import { useReaderLayout, type ReaderLayout } from '../../../app/use-media-query';
import { useAppSettings } from '../../../data/repos';
import { knownProgressBar, railSide } from './controls-placement';
import { PHONE_TOOL_ROW_GAP, PHONE_TOOL_ROW_HEIGHT, useReaderChrome } from './use-reader-chrome';

const MAX_DRAWER_WIDTH = 420;
const DRAWER_VIEWPORT_FRACTION = 0.45;
const PHONE_TOP_CLEARANCE = 56;
const WIDE_TOP_CLEARANCE = 60;

const PHONE_LABEL_INSETS = {
  start: PHONE_TOP_CLEARANCE,
  end: PHONE_TOOL_ROW_GAP + PHONE_TOOL_ROW_HEIGHT,
};
const WIDE_LABEL_INSETS = { start: WIDE_TOP_CLEARANCE, end: 0 };

/** What the label of a side bar leaves free: the top row and, on a standing phone, the tool row. */
export function readerLabelInsets(layout: ReaderLayout): { start: number; end: number } {
  return layout === 'phone' ? PHONE_LABEL_INSETS : WIDE_LABEL_INSETS;
}

function readViewportWidth(): number {
  if (typeof window !== 'undefined' && window.innerWidth > 0) {
    return window.innerWidth;
  }
  return 1440;
}

export interface ReaderFrameOptions {
  /** The bar chosen for the work; `null` = follow the app. */
  ownBar: ProgressBarPosition | null;
  /** The panel open now is one that the desktop layout shows in a drawer. */
  panelInDrawer: boolean;
  /** The reader has no bar to show: no space is kept for it. */
  barHidden?: boolean;
}

export interface ReaderFrame {
  layout: ReaderLayout;
  /** `null` while it is not known. */
  barPosition: ProgressBarPosition | null;
  railSide: 'left' | 'right';
  /** Width of the drawer open now, in px; 0 without it. The reader sets `--drawer-width` with it. */
  drawerWidth: number;
  viewportWidth: number;
}

/** Where the controls of a reader go, published on the document root for what lives outside it. */
export function useReaderFrame({
  ownBar,
  panelInDrawer,
  barHidden = false,
}: ReaderFrameOptions): ReaderFrame {
  const layout = useReaderLayout();
  const appSettings = useAppSettings();
  const [viewportWidth, setViewportWidth] = useState(readViewportWidth);

  const barPosition = barHidden ? 'hidden' : knownProgressBar(ownBar, appSettings);
  const side = barPosition !== null ? railSide(barPosition) : 'right';
  const drawerWidth =
    layout === 'desktop' && panelInDrawer
      ? Math.min(MAX_DRAWER_WIDTH, Math.floor(viewportWidth * DRAWER_VIEWPORT_FRACTION))
      : 0;

  useReaderChrome({ layout, bar: barPosition, railSide: side, drawerWidth });

  useEffect(() => {
    const syncWidth = (): void => {
      const next = readViewportWidth();
      setViewportWidth((current) => (current === next ? current : next));
    };
    window.addEventListener('resize', syncWidth, { passive: true });
    return () => window.removeEventListener('resize', syncWidth);
  }, []);

  return { layout, barPosition, railSide: side, drawerWidth, viewportWidth };
}

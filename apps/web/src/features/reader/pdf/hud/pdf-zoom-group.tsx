import type { ReactElement } from 'react';
import { PDF_LABELS } from '../../../../constants/labels';
import { MAX_ZOOM, MIN_ZOOM } from '../zoom';
import type { PdfZoom } from '../zoom';
import styles from './pdf-zoom-group.module.css';

export interface PdfZoomGroupProps {
  zoom: PdfZoom;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  /** A pill of its own near the bottom; without it, part of the tool row of a standing phone. */
  floating: boolean;
}

export function PdfZoomGroup({
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  floating,
}: PdfZoomGroupProps): ReactElement {
  return (
    <div
      role="group"
      aria-label={PDF_LABELS.zoomGroup}
      className={floating ? `${styles.group} ${styles.floating}` : styles.group}
    >
      <button
        type="button"
        className={styles.step}
        aria-label={PDF_LABELS.zoomOut}
        disabled={zoom <= MIN_ZOOM}
        onClick={onZoomOut}
      >
        <span aria-hidden="true">−</span>
      </button>
      <button
        type="button"
        className={styles.value}
        aria-label={PDF_LABELS.zoomValueFull(zoom)}
        onClick={onZoomReset}
      >
        {PDF_LABELS.zoomValue(zoom)}
      </button>
      <button
        type="button"
        className={styles.step}
        aria-label={PDF_LABELS.zoomIn}
        disabled={zoom >= MAX_ZOOM}
        onClick={onZoomIn}
      >
        <span aria-hidden="true">+</span>
      </button>
    </div>
  );
}

import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { PDF_LABELS } from '../../../../constants/labels';
import type { PdfZoom } from '../zoom';
import styles from './page-zoom-chip.module.css';

const MIN_ZOOM_PERCENT = 50;
const MAX_ZOOM_PERCENT = 300;

export interface PageZoomChipProps {
  pageNumber: number;
  numPages: number;
  onPageJump: (pageNumber: number) => void;
  zoom: PdfZoom;
  effectivePercent: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
}

function parseTargetPage(raw: string, numPages: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > numPages) return null;
  return parsed;
}

export function PageZoomChip({
  pageNumber,
  numPages,
  onPageJump,
  zoom,
  effectivePercent,
  onZoomIn,
  onZoomOut,
  onZoomReset,
}: PageZoomChipProps): ReactElement {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const pageButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef(false);
  const closingRef = useRef(false);

  useLayoutEffect(() => {
    if (isEditing) {
      const input = inputRef.current;
      if (input) {
        input.focus();
        input.select();
      }
      return;
    }

    if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      pageButtonRef.current?.focus();
    }
  }, [isEditing]);

  function startEditing(): void {
    closingRef.current = false;
    setDraft(String(pageNumber));
    setIsEditing(true);
  }

  function closeEditor(restoreFocus: boolean): void {
    closingRef.current = true;
    restoreFocusRef.current = restoreFocus;
    setIsEditing(false);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const target = parseTargetPage(draft, numPages);
      if (target !== null) {
        onPageJump(target);
      }
      closeEditor(true);
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeEditor(true);
    }
  }

  function handleInputBlur(): void {
    if (closingRef.current) {
      closingRef.current = false;
      return;
    }
    setIsEditing(false);
  }

  const isFitWidth = zoom.mode === 'fit-width';
  const zoomLabelText = isFitWidth ? PDF_LABELS.fitWidth : PDF_LABELS.zoomPercent(zoom.percent);
  const zoomLabelAria = isFitWidth ? PDF_LABELS.fitWidthFull : PDF_LABELS.zoomReset(zoom.percent);
  const zoomLabelClasses = isFitWidth
    ? `${styles.zoomLabel} ${styles.zoomLabelActive}`
    : `${styles.zoomLabel} ${styles.zoomLabelPercent}`;

  return (
    <div
      role="group"
      aria-label={PDF_LABELS.pageControls}
      className={styles.chip}
      onClick={(event) => event.stopPropagation()}
    >
      {isEditing ? (
        <span className={styles.pageEditor}>
          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            aria-label={PDF_LABELS.pageInput}
            className={styles.pageInput}
            value={draft}
            size={Math.max(2, String(numPages).length)}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleInputKeyDown}
            onBlur={handleInputBlur}
          />
          <span className={styles.pageTotal}>{PDF_LABELS.pageOf(numPages)}</span>
        </span>
      ) : (
        <button
          ref={pageButtonRef}
          type="button"
          className={styles.pageButton}
          aria-label={PDF_LABELS.pageIndicator(pageNumber, numPages)}
          onClick={startEditing}
        >
          <span className={styles.pageCurrent}>{pageNumber}</span>{' '}
          <span className={styles.pageTotal}>{PDF_LABELS.pageOf(numPages)}</span>
        </button>
      )}

      <span className={styles.divider} aria-hidden="true" />

      <div className={styles.zoomGroup}>
        <button
          type="button"
          className={styles.zoomButton}
          aria-label={PDF_LABELS.zoomOut}
          disabled={effectivePercent <= MIN_ZOOM_PERCENT}
          onClick={onZoomOut}
        >
          <span aria-hidden="true">−</span>
        </button>

        <button
          type="button"
          className={zoomLabelClasses}
          aria-label={zoomLabelAria}
          aria-pressed={isFitWidth}
          onClick={onZoomReset}
        >
          {zoomLabelText}
        </button>

        <button
          type="button"
          className={styles.zoomButton}
          aria-label={PDF_LABELS.zoomIn}
          disabled={effectivePercent >= MAX_ZOOM_PERCENT}
          onClick={onZoomIn}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
    </div>
  );
}

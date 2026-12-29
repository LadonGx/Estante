import { useEffect, useId } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { CLOSE_LABEL } from '../constants/labels';
import { IconButton } from './icon-button';
import { IconClose } from './icons';
import { topModalDialog } from './modal-stack';
import styles from './sheet.module.css';
import { useModalDialog } from './use-modal-dialog';

export type SheetBackdrop = 'default' | 'light';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** A cover or an icon beside the title. */
  media?: ReactNode;
  /** `light` keeps the page behind the sheet visible while options change. */
  backdrop?: SheetBackdrop;
  children: ReactNode;
  footer?: ReactNode;
}

function isOverSheetOverlay(target: EventTarget | null, dialog: HTMLDialogElement): boolean {
  if (topModalDialog() !== dialog) return true;
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-over-sheet], [data-tone]') !== null) return true;
  const closestDialog = target.closest('dialog');
  return closestDialog !== null && closestDialog !== dialog;
}

function findScrollableAncestor(
  target: EventTarget | null,
  boundary: HTMLElement,
): HTMLElement | null {
  let node = target instanceof Element ? target : null;
  if (!node || !boundary.contains(node)) return null;
  while (node && node !== boundary) {
    if (node instanceof HTMLElement) {
      const overflowY = window.getComputedStyle(node).overflowY;
      if (
        (overflowY === 'auto' || overflowY === 'scroll') &&
        node.scrollHeight > node.clientHeight + 1
      ) {
        return node;
      }
    }
    node = node.parentElement;
  }
  return null;
}

/** A modal sheet that comes from the bottom of the window. */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  media,
  backdrop = 'default',
  children,
  footer,
}: SheetProps): ReactElement {
  const { dialogRef, dialogProps } = useModalDialog(open, onClose, 'sheet');
  const titleId = useId();

  // Only for `backdrop="light"` (reader sheets): blocks vertical wheel and touch scrolling from
  // reaching the document behind the sheet without touching `overflow` on `html`/`body`.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || backdrop !== 'light' || !dialog) return;

    let touchStartX = 0;
    let touchStartY = 0;

    const handleWheel = (event: WheelEvent): void => {
      if (event.ctrlKey) return;
      if (isOverSheetOverlay(event.target, dialog)) return;
      const inSheet = event.target instanceof Node && dialog.contains(event.target);
      if (inSheet && Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;

      const scroller = findScrollableAncestor(event.target, dialog);
      if (!scroller) {
        event.preventDefault();
        return;
      }
      const atTop = scroller.scrollTop <= 0;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
      if ((event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom)) {
        event.preventDefault();
      }
    };

    const handleTouchStart = (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (!touch) return;
      touchStartX = touch.clientX;
      touchStartY = touch.clientY;
    };

    const handleTouchMove = (event: TouchEvent): void => {
      const touch = event.touches[0];
      // Multi-touch pinch gestures stay with the browser.
      if (!touch || event.touches.length !== 1) return;
      if (isOverSheetOverlay(event.target, dialog)) return;

      const deltaX = touch.clientX - touchStartX;
      const deltaY = touch.clientY - touchStartY;
      const inSheet = event.target instanceof Node && dialog.contains(event.target);
      if (inSheet && Math.abs(deltaX) > Math.abs(deltaY)) return;

      const scroller = findScrollableAncestor(event.target, dialog);
      if (!scroller) {
        event.preventDefault();
        return;
      }
      const atTop = scroller.scrollTop <= 0;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
      if ((deltaY > 0 && atTop) || (deltaY < 0 && atBottom)) {
        event.preventDefault();
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    window.addEventListener('touchstart', handleTouchStart, { passive: true, capture: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: false, capture: true });
    return () => {
      window.removeEventListener('wheel', handleWheel, { capture: true });
      window.removeEventListener('touchstart', handleTouchStart, { capture: true });
      window.removeEventListener('touchmove', handleTouchMove, { capture: true });
    };
  }, [open, backdrop, dialogRef]);

  return (
    <dialog
      ref={dialogRef}
      className={styles.sheet}
      data-backdrop={backdrop === 'light' ? 'light' : undefined}
      aria-labelledby={open ? titleId : undefined}
      hidden={!open}
      {...dialogProps}
    >
      {open ? (
        <div className={styles.panel}>
          <span className={styles.handle} aria-hidden="true" />
          <header className={styles.header}>
            {media !== undefined && <div className={styles.media}>{media}</div>}
            <div className={styles.heading}>
              <h2 id={titleId} className={styles.title}>
                {title}
              </h2>
              {subtitle !== undefined && subtitle !== '' && (
                <p className={styles.subtitle}>{subtitle}</p>
              )}
            </div>
            <IconButton label={CLOSE_LABEL} className={styles.close} onClick={onClose}>
              <IconClose size={18} />
            </IconButton>
          </header>
          <div data-panel-body="true" className={styles.body}>
            {children}
          </div>
          {footer !== undefined && <footer className={styles.footer}>{footer}</footer>}
        </div>
      ) : null}
    </dialog>
  );
}

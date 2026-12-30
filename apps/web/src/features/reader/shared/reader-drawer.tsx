import { useEffect, useId, useRef } from 'react';
import type { MouseEvent, PointerEvent, ReactElement, ReactNode } from 'react';
import { CLOSE_LABEL } from '../../../constants/labels';
import { IconButton, IconClose } from '../../../ui';
import styles from './reader-drawer.module.css';

export interface ReaderDrawerProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}

function stopEvent(event: MouseEvent | PointerEvent): void {
  event.stopPropagation();
}

/**
 * Non-modal side drawer for desktop reader panels: slides with `transform` only, moves focus to
 * its title on open, and returns focus to the previous element on close.
 */
export function ReaderDrawer({
  title,
  subtitle,
  onClose,
  children,
}: ReaderDrawerProps): ReactElement {
  const titleId = useId();
  const drawerRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    titleRef.current?.focus();

    return () => {
      if (opener && opener.isConnected) {
        opener.focus();
      }
    };
  }, []);

  // Prevent wheel events over the drawer (header or non-overflowing/edge body) from chaining to
  // the reading document behind it, while keeping browser zoom and horizontal scroll working.
  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;

    const handleWheel = (event: WheelEvent): void => {
      if (event.ctrlKey) return;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const body = bodyRef.current;
      if (
        !body ||
        !(event.target instanceof Node) ||
        !body.contains(event.target) ||
        body.scrollHeight <= body.clientHeight + 1
      ) {
        event.preventDefault();
        return;
      }
      const atTop = body.scrollTop <= 0;
      const atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 1;
      if ((event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom)) {
        event.preventDefault();
      }
    };

    drawer.addEventListener('wheel', handleWheel, { passive: false });
    return () => drawer.removeEventListener('wheel', handleWheel);
  }, []);

  return (
    <section
      ref={drawerRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      className={styles.drawer}
      onPointerDown={stopEvent}
      onClick={stopEvent}
    >
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 id={titleId} ref={titleRef} tabIndex={-1} className={styles.title}>
            {title}
          </h2>
          {subtitle !== undefined && subtitle !== '' ? (
            <p className={styles.subtitle}>{subtitle}</p>
          ) : null}
        </div>
        <IconButton label={CLOSE_LABEL} className={styles.close} onClick={onClose}>
          <IconClose size={18} />
        </IconButton>
      </header>
      <div ref={bodyRef} data-panel-body="true" className={styles.body}>
        {children}
      </div>
    </section>
  );
}

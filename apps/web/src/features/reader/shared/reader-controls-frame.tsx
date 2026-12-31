import { useLayoutEffect, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import styles from './reader-controls-frame.module.css';

export interface ReaderControlsFrameProps {
  visible: boolean;
  /** The controls that hide: the top row and the tools. */
  children: ReactNode;
  /** The progress bar, which stays when the controls are hidden. */
  bar?: ReactNode;
}

/**
 * Viewport-pinned frame over the reading area, so the controls stay still on scroll. It ends before
 * the drawer by `--drawer-width`, which the reader sets on an ancestor.
 */
export function ReaderControlsFrame({
  visible,
  children,
  bar,
}: ReaderControlsFrameProps): ReactElement {
  const controlsRef = useRef<HTMLDivElement>(null);

  // Hiding makes the controls inert: a control inside them must not keep the focus.
  useLayoutEffect(() => {
    if (visible) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && controlsRef.current?.contains(focused)) {
      focused.blur();
    }
  }, [visible]);

  return (
    <div className={styles.chromeFrame} data-reader-chrome="true">
      <div
        ref={controlsRef}
        className={
          visible ? styles.controlsLayer : `${styles.controlsLayer} ${styles.controlsHidden}`
        }
        inert={!visible}
        aria-hidden={!visible}
        data-testid="reader-controls"
      >
        {children}
      </div>
      {bar}
    </div>
  );
}

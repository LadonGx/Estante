import type { ReactElement, ReactNode, RefObject } from 'react';
import { SPREAD_GAP_PX } from './page-size';
import { usePagedInput, type PagedInputOptions } from './paged-input';
import { usePagedScroll } from './paged-scroll';
import styles from './paged-stage.module.css';
import type { ReaderFit } from './types';

export interface PagedStageProps extends Omit<PagedInputOptions, 'onZoomPoint'> {
  stageRef: RefObject<HTMLDivElement | null>;
  fit: ReaderFit;
  /** Which pages are on screen. */
  pageKey: string;
  /** Every page on screen has its size (or failed). */
  sized: boolean;
  /** Changes when something on screen takes another size. */
  sizesKey: string;
  /** The pages are behind the loading placeholder. */
  covered?: boolean;
  /** The pages of the window. */
  children: ReactNode;
}

/** The area of the paged views: scrolls sideways inside itself, never the document. */
export function PagedStage({
  stageRef,
  fit,
  pageKey,
  sized,
  sizesKey,
  covered = false,
  children,
  ...input
}: PagedStageProps): ReactElement {
  const { holdPoint } = usePagedScroll({
    stageRef,
    pageKey,
    sized,
    sizesKey,
    zoom: input.zoom,
    direction: input.direction,
  });
  const handlers = usePagedInput({ ...input, stageRef, onZoomPoint: holdPoint });

  // Fitted to the screen and not zoomed, nothing scrolls.
  const flows = fit !== 'screen' || input.zoom > 1;
  const stageClassName = [
    styles.stage,
    flows ? styles.width : styles.screen,
    input.wide ? styles.wide : undefined,
  ]
    .filter(Boolean)
    .join(' ');
  const sheetClassName = [
    styles.sheet,
    fit === 'width' ? styles.fromTop : undefined,
    input.direction === 'rtl' ? styles.rightToLeft : undefined,
    covered ? styles.covered : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={stageRef} className={stageClassName} data-testid="paged-stage" {...handlers}>
      <div className={sheetClassName} style={{ columnGap: SPREAD_GAP_PX }}>
        {children}
      </div>
    </div>
  );
}

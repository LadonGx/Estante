import { useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { pageBox, pagedPageSize, type Size } from './page-size';
import { useReadingArea } from './paged-area';
import { PagedPage } from './paged-page';
import { describeShown, usePageReports, useSkipPage } from './paged-reports';
import { PagedStage } from './paged-stage';
import type { PagedViewProps } from './types';

export type SinglePageViewProps = PagedViewProps;

/** Object URL window around the current page: previous 1, current, next 2. */
const WINDOW_OFFSETS = [-1, 0, 1, 2] as const;

function pageWindow(pageIndex: number, total: number): number[] {
  const indices: number[] = [];
  for (const offset of WINDOW_OFFSETS) {
    const index = pageIndex + offset;
    if (index >= 0 && index < total) indices.push(index);
  }
  return indices;
}

export function SinglePageView({
  source,
  total,
  pageIndex,
  fit,
  stretch,
  cropBorders,
  filter,
  zoom,
  onZoomChange,
  swipeToTurn,
  direction,
  drawerWidth = 0,
  onAction,
  onReadyChange,
}: SinglePageViewProps): ReactElement {
  const stageRef = useRef<HTMLDivElement>(null);
  const { live, onReport } = usePageReports();
  const skip = useSkipPage(onAction);
  const area = useReadingArea(stageRef, drawerWidth, `${pageIndex}|${fit}|${zoom}|${cropBorders}`);
  const box = pageBox(area, false);

  const sizeOf = (index: number): Size | null => {
    const report = live.get(index);
    if (report === undefined || report.failed) return null;
    return pagedPageSize({
      natural: report.natural,
      crop: report.crop,
      box,
      fit,
      stretch,
      zoom,
    });
  };

  const ready = live.has(pageIndex);
  useEffect(() => {
    onReadyChange?.(ready);
  }, [ready, onReadyChange]);

  const shownWidth = sizeOf(pageIndex)?.width ?? 0;

  return (
    <PagedStage
      stageRef={stageRef}
      fit={fit}
      pageKey={String(pageIndex)}
      sized={ready}
      sizesKey={describeShown([pageIndex], live, sizeOf)}
      direction={direction}
      zoom={zoom}
      onZoomChange={onZoomChange}
      swipeToTurn={swipeToTurn}
      wide={shownWidth > area.width + 0.5}
      onAction={onAction}
    >
      {pageWindow(pageIndex, total).map((index) => (
        <PagedPage
          key={index}
          source={source}
          pageIndex={index}
          total={total}
          visible={index === pageIndex}
          settles={index === pageIndex}
          size={sizeOf(index)}
          box={box}
          filter={filter}
          cropBorders={cropBorders}
          onReport={onReport}
          onSkip={skip}
        />
      ))}
    </PagedStage>
  );
}

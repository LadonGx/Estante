import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReactElement } from 'react';
import type { Spread } from '@estante/shared';
import { LOADING_LABELS } from '../../../constants/labels';
import { Skeleton, useDelayedLoading } from '../../../ui';
import { useReaderSettled } from '../reader-shell';
import {
  hasPage,
  isWideKnown,
  pagesOf,
  resolveRequest,
  settledAnchor,
  spreadsFor,
  windowPages,
  type Book,
  type SpreadRequest,
} from './double-page-view.spreads';
import { SPREAD_GAP_PX, pageBox, pagedPageSize, type Size } from './page-size';
import { useReadingArea } from './paged-area';
import { PagedPage } from './paged-page';
import { describeShown, usePageReports, useSkipPage } from './paged-reports';
import { PagedStage } from './paged-stage';
import styles from './paged-stage.module.css';
import type { DoublePageViewProps } from './types';

interface Model {
  readonly anchor: number;
  /** On screen. Its pair never changes while it is. */
  readonly shown: Spread | null;
  /** Wanted and not on screen yet. */
  readonly request: SpreadRequest | null;
}

const OPENING: Model = {
  anchor: 0,
  shown: null,
  request: { base: 'open', steps: 0, report: false },
};

export function DoublePageView({
  ref,
  source,
  total,
  pageIndex,
  offset,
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
  onPageChange,
  onReadyChange,
}: DoublePageViewProps): ReactElement {
  const stageRef = useRef<HTMLDivElement>(null);
  const { live, known, onReport } = usePageReports();
  const skip = useSkipPage(onAction);

  const [model, setModel] = useState<Model>(OPENING);
  /** The handle may be called twice before a render. */
  const modelRef = useRef(model);
  const update = useCallback((next: Model): void => {
    modelRef.current = next;
    setModel(next);
  }, []);

  const bookOf = (from: Model): Book => ({
    total,
    offset,
    pageIndex,
    anchor: from.anchor,
    shown: from.shown,
    known,
  });

  const { shown, request } = model;
  const resolved = request === null ? null : resolveRequest(request, bookOf(model));
  const ready =
    resolved !== null &&
    resolved.missing.length === 0 &&
    pagesOf(resolved.target).every((page) => live.has(page));
  const placeholder = useDelayedLoading(request !== null && shown !== null && !ready);

  const reportedRef = useRef<number | null>(null);
  const valueOf = (spread: Spread): number =>
    spread.last === total - 1 ? total - 1 : spread.first;
  const report = (page: number): void => {
    reportedRef.current = page;
    onPageChange(page);
  };

  // A changed offset or a saved page moved from outside: corrections, never reported.
  const seenRef = useRef({ offset, pageIndex });
  useLayoutEffect(() => {
    const seen = seenRef.current;
    seenRef.current = { offset, pageIndex };
    const current = modelRef.current;
    if (current.shown === null) return;
    if (seen.offset !== offset) {
      update({ ...current, request: { base: 'offset', steps: 0, report: false } });
      return;
    }
    if (seen.pageIndex === pageIndex || hasPage(current.shown, pageIndex)) return;
    const pending = current.request;
    if (pending !== null && hasPage(resolveRequest(pending, bookOf(current)).target, pageIndex)) {
      return;
    }
    update({ ...current, request: { base: { jump: pageIndex }, steps: 0, report: false } });
  });

  useLayoutEffect(() => {
    if (!ready || placeholder || resolved === null || modelRef.current !== model) return;
    const { target, anchor } = resolved;
    update({ anchor: settledAnchor(anchor, target, known), shown: target, request: null });
    const asked = model.request;
    if (asked !== null && (asked.report || asked.steps !== 0)) report(valueOf(target));
  });

  useImperativeHandle(ref, () => ({
    turn(step) {
      const current = modelRef.current;
      const pending: SpreadRequest = current.request ?? { base: 'shown', steps: 0, report: false };
      const wanted = { ...pending, steps: pending.steps + step };
      const { steps } = resolveRequest(wanted, bookOf(current));
      // Nothing further that way.
      if (steps === pending.steps) {
        // Still on its way: nothing more to ask, and nothing was read yet.
        if (current.request !== null) return true;
        // Opened at the end: asking for more is having read it.
        if (step === 1 && reportedRef.current !== total - 1) report(total - 1);
        return false;
      }
      const backWhereItWas = pending.base === 'shown' && steps === 0;
      update({ ...current, request: backWhereItWas ? null : { ...pending, steps } });
      return true;
    },
    goTo(index) {
      const current = modelRef.current;
      const page = Math.min(Math.max(index, 0), total - 1);
      if (page !== 0 && current.shown !== null && hasPage(current.shown, page)) {
        update({ ...current, request: null });
        report(valueOf(current.shown));
        return;
      }
      update({ ...current, request: { base: { jump: page }, steps: 0, report: true } });
    },
  }));

  const settled = shown !== null;
  useReaderSettled(settled);
  const onScreenAsAsked = settled && request === null;
  useEffect(() => {
    onReadyChange?.(onScreenAsAsked);
  }, [onScreenAsAsked, onReadyChange]);

  const focus = resolved?.target ?? shown ?? { first: pageIndex, last: pageIndex };
  const pages = windowPages({
    spreads: spreadsFor(resolved?.anchor ?? model.anchor, total, known),
    shown,
    focus,
    missing: resolved?.missing ?? [],
  });

  const area = useReadingArea(
    stageRef,
    drawerWidth,
    `${shown?.first}|${fit}|${zoom}|${cropBorders}`,
  );
  const shownPages = pagesOf(shown);

  // Half of the area each in a pair; a wide page takes all of it.
  const boxOf = (page: number): Size => {
    const inPair = shownPages.length === 2 && shownPages.includes(page);
    return pageBox(area, inPair || !isWideKnown(known, page));
  };
  const sizeOf = (page: number): Size | null => {
    const found = live.get(page);
    if (found === undefined || found.failed) return null;
    return pagedPageSize({
      natural: found.natural,
      crop: found.crop,
      box: boxOf(page),
      fit,
      stretch,
      zoom,
    });
  };

  const shownWidth = shownPages.reduce(
    (width, page) => width + (sizeOf(page)?.width ?? boxOf(page).width),
    SPREAD_GAP_PX * Math.max(0, shownPages.length - 1),
  );

  return (
    <>
      <PagedStage
        stageRef={stageRef}
        fit={fit}
        pageKey={shown === null ? '' : `${shown.first}-${shown.last}`}
        sized={shownPages.length > 0 && shownPages.every((page) => live.has(page))}
        sizesKey={describeShown(shownPages, live, sizeOf)}
        covered={placeholder}
        direction={direction}
        zoom={zoom}
        onZoomChange={onZoomChange}
        swipeToTurn={swipeToTurn}
        wide={shownWidth > area.width + 0.5}
        onAction={onAction}
      >
        {pages.map((page) => (
          <PagedPage
            key={page}
            source={source}
            pageIndex={page}
            total={total}
            visible={shownPages.includes(page)}
            size={sizeOf(page)}
            box={boxOf(page)}
            filter={filter}
            cropBorders={cropBorders}
            onReport={onReport}
            onSkip={skip}
          />
        ))}
      </PagedStage>
      {placeholder ? (
        <div className={styles.waiting} data-testid="spread-placeholder" aria-busy="true">
          <span className="visually-hidden">{LOADING_LABELS.page(focus.first + 1)}</span>
          <Skeleton className={styles.waitingShape} radius={0} />
        </div>
      ) : null}
    </>
  );
}

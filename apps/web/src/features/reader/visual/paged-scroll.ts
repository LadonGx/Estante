// Where the paged views are scrolled: the start of a new page, and the same point of the page kept
// when its size changes. All of it is correction: nothing here turns a page.
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { ReaderDirection } from './types';
import { fractionAt } from './zoom';

/** How far from where the code left it a scroll still counts as the code's. */
const EPSILON_PX = 2;

/** Where a page image was when last measured: after a size change it can no longer be read. */
interface Geometry {
  page: string;
  /** From the top of the document. */
  top: number;
  /** From the start of the content of the stage. */
  left: number;
  width: number;
  height: number;
  scrollY: number;
  scrollX: number;
  viewportHeight: number;
  areaWidth: number;
}

/** A point of a page, as fractions of its image. */
interface Anchor {
  page: string;
  fx: number;
  fy: number;
}

/** An anchor and where it goes: `x` from the left of the stage, `y` from the top of the window. */
interface Target extends Anchor {
  x: number;
  y: number;
}

interface Memory {
  pageKey: string | null;
  sizesKey: string;
  zoom: number;
  width: number;
  /** A new page: still to be put at the side where reading begins. */
  starting: boolean;
  measured: Geometry | null;
  held: Anchor | null;
  zoomPoint: Target | null;
  code: { x: number; y: number } | null;
}

function shownImages(stage: HTMLElement): HTMLImageElement[] {
  return Array.from(stage.querySelectorAll<HTMLImageElement>('[data-shown="true"] img'));
}

function pageOf(image: HTMLImageElement): string {
  return image.closest<HTMLElement>('[data-page]')?.dataset.page ?? '';
}

/** The page under `clientX`, or the first on screen. */
function imageAt(stage: HTMLElement, clientX: number): HTMLImageElement | null {
  const images = shownImages(stage);
  if (images.length < 2) return images[0] ?? null;
  const under = images.find((image) => {
    // The box, which clips: with cropped borders the image reaches past it, over the neighbor.
    const rect = (image.parentElement ?? image).getBoundingClientRect();
    return clientX >= rect.left && clientX <= rect.right;
  });
  return under ?? images[0] ?? null;
}

function measure(stage: HTMLElement, image: HTMLImageElement): Geometry | null {
  const rect = image.getBoundingClientRect();
  if (!(rect.width > 0) || !(rect.height > 0)) return null;
  return {
    page: pageOf(image),
    top: rect.top + window.scrollY,
    left: rect.left - stage.getBoundingClientRect().left + stage.scrollLeft,
    width: rect.width,
    height: rect.height,
    scrollY: window.scrollY,
    scrollX: stage.scrollLeft,
    viewportHeight: window.innerHeight,
    areaWidth: stage.clientWidth,
  };
}

function capture(stage: HTMLElement, memory: Memory): void {
  const image = imageAt(stage, stage.getBoundingClientRect().left + stage.clientWidth / 2);
  if (image === null) return;
  const measured = measure(stage, image);
  if (measured === null) return;
  memory.measured = measured;
  memory.starting = false;
  if (stage.clientWidth > 0) memory.width = stage.clientWidth;
}

/**
 * What was at the middle of the area right before the size changed, unless that point is being held
 * and the person has not scrolled since.
 */
function renew(memory: Memory): Anchor | null {
  const measured = memory.measured;
  if (measured === null) return null;
  const scrollY = window.scrollY;
  // A page that got shorter may already have pushed the scroll up to its end.
  const clamped =
    scrollY < measured.scrollY &&
    scrollY + window.innerHeight >= document.documentElement.scrollHeight - EPSILON_PX;
  const scrolled = !clamped && Math.abs(scrollY - measured.scrollY) > EPSILON_PX;
  if (memory.held !== null && memory.held.page === measured.page && !scrolled) return memory.held;

  const middle = (clamped ? measured.scrollY : scrollY) + measured.viewportHeight / 2;
  return {
    page: measured.page,
    fx: (measured.scrollX + measured.areaWidth / 2 - measured.left) / measured.width,
    fy: (middle - measured.top) / measured.height,
  };
}

function apply(stage: HTMLElement, memory: Memory, target: Target): void {
  const image =
    shownImages(stage).find((candidate) => pageOf(candidate) === target.page) ??
    shownImages(stage)[0];
  if (image === undefined) return;
  const rect = image.getBoundingClientRect();
  if (!(rect.height > 0)) return;
  const top = rect.top + window.scrollY + target.fy * rect.height - target.y;
  const left =
    rect.left -
    stage.getBoundingClientRect().left +
    stage.scrollLeft +
    target.fx * rect.width -
    target.x;
  window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  stage.scrollLeft = Math.max(0, left);
  memory.code = { x: stage.scrollLeft, y: window.scrollY };
  memory.measured = measure(stage, image);
}

function hold(stage: HTMLElement, memory: Memory, anchor: Anchor): void {
  memory.held = anchor;
  apply(stage, memory, { ...anchor, x: stage.clientWidth / 2, y: window.innerHeight / 2 });
}

export interface PagedScrollOptions {
  stageRef: RefObject<HTMLDivElement | null>;
  /** Which pages are on screen. */
  pageKey: string;
  /** Every page on screen has its size (or failed). */
  sized: boolean;
  sizesKey: string;
  zoom: number;
  direction: ReaderDirection;
}

export function usePagedScroll({
  stageRef,
  pageKey,
  sized,
  sizesKey,
  zoom,
  direction,
}: PagedScrollOptions): {
  /** A gesture is about to zoom: the point under it stays there. Window coordinates. */
  holdPoint(point: { x: number; y: number }): void;
} {
  const memoryRef = useRef<Memory>({
    pageKey: null,
    sizesKey: '',
    zoom,
    width: 0,
    starting: true,
    measured: null,
    held: null,
    zoomPoint: null,
    code: null,
  });

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (stage === null) return;
    const memory = memoryRef.current;

    if (memory.pageKey !== pageKey) {
      memory.pageKey = pageKey;
      memory.measured = null;
      memory.held = null;
      memory.zoomPoint = null;
      memory.code = null;
      memory.starting = true;
      window.scrollTo(0, 0);
    }

    const width = stage.clientWidth;
    const widthChanged = memory.width > 0 && width > 0 && width !== memory.width;
    if (width > 0) memory.width = width;
    const sizesChanged = memory.sizesKey !== sizesKey;
    const zoomChanged = memory.zoom !== zoom;
    memory.sizesKey = sizesKey;
    memory.zoom = zoom;
    // A gesture's point is for the zoom it asked, never for a later one.
    const point = zoomChanged ? memory.zoomPoint : null;
    if (zoomChanged) memory.zoomPoint = null;

    if (memory.starting) {
      if (!sized) return;
      memory.starting = false;
      // The browser clamps it to the end: where right-to-left reading begins.
      stage.scrollLeft = direction === 'rtl' ? stage.scrollWidth : 0;
      capture(stage, memory);
      return;
    }
    if (!widthChanged && !sizesChanged) return;

    if (point !== null) {
      memory.held = null;
      apply(stage, memory, point);
      return;
    }
    const anchor = renew(memory);
    if (anchor === null) capture(stage, memory);
    else hold(stage, memory, anchor);
  });

  useEffect(() => {
    const stage = stageRef.current;
    if (stage === null) return undefined;
    const memory = memoryRef.current;

    // Intent alone (tap, wheel at a dead end) never releases the point held; only a real scroll
    // away from where the code left it replaces it.
    const onScroll = (): void => {
      const code = memory.code;
      if (
        code !== null &&
        Math.abs(window.scrollY - code.y) <= EPSILON_PX &&
        Math.abs(stage.scrollLeft - code.x) <= EPSILON_PX
      ) {
        return;
      }
      // The width just changed and nothing rendered yet: put the point back, do not replace it.
      if (memory.width > 0 && stage.clientWidth > 0 && stage.clientWidth !== memory.width) {
        memory.width = stage.clientWidth;
        const anchor = renew(memory);
        if (anchor !== null) hold(stage, memory, anchor);
        return;
      }
      memory.held = null;
      memory.code = null;
      capture(stage, memory);
    };

    // Only the height changed: the page stays still, and its middle is now another point.
    const onResize = (): void => {
      const measured = memory.measured;
      if (measured === null || stage.clientWidth !== memory.width) return;
      if (measured.viewportHeight === window.innerHeight) return;
      memory.held = null;
      capture(stage, memory);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    stage.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      stage.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, [stageRef]);

  const holdPoint = useCallback(
    ({ x, y }: { x: number; y: number }): void => {
      const stage = stageRef.current;
      if (stage === null) return;
      const image = imageAt(stage, x);
      if (image === null) return;
      const rect = image.getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0)) return;
      memoryRef.current.zoomPoint = {
        page: pageOf(image),
        fx: fractionAt(x, rect.left, rect.width),
        fy: fractionAt(y, rect.top, rect.height),
        x: x - stage.getBoundingClientRect().left,
        y,
      };
    },
    [stageRef],
  );

  return { holdPoint };
}

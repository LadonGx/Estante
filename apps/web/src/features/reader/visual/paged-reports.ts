import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { CropRect, Size } from './page-size';

/** What a mounted page tells: nothing until it can be shown, or cannot. */
export type PageReport =
  | { readonly failed: true }
  | { readonly failed: false; readonly natural: Size; readonly crop: CropRect | null };

export interface PageReports {
  /** Mounted pages that are loaded or failed. */
  readonly live: ReadonlyMap<number, PageReport>;
  /** Natural sizes of every page seen while the view is mounted: numbers only, no images. */
  readonly known: ReadonlyMap<number, Size | 'failed'>;
}

const EMPTY: PageReports = { live: new Map(), known: new Map() };

function sameCrop(a: CropRect | null, b: CropRect | null): boolean {
  if (a === null || b === null) return a === b;
  return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
}

function sameReport(a: PageReport | undefined, b: PageReport): boolean {
  if (a === undefined) return false;
  if (a.failed || b.failed) return a.failed === b.failed;
  return (
    a.natural.width === b.natural.width &&
    a.natural.height === b.natural.height &&
    sameCrop(a.crop, b.crop)
  );
}

function sameKnown(a: Size | 'failed' | undefined, b: Size | 'failed'): boolean {
  if (a === undefined || a === 'failed' || b === 'failed') return a === b;
  return a.width === b.width && a.height === b.height;
}

export function usePageReports(): PageReports & {
  /** `null`: the page is loading again or left the window. */
  onReport(pageIndex: number, report: PageReport | null): void;
} {
  const [reports, setReports] = useState<PageReports>(EMPTY);

  const onReport = useCallback((pageIndex: number, report: PageReport | null): void => {
    setReports((current) => {
      if (report === null) {
        if (!current.live.has(pageIndex)) return current;
        const live = new Map(current.live);
        live.delete(pageIndex);
        return { live, known: current.known };
      }
      if (sameReport(current.live.get(pageIndex), report)) return current;
      const live = new Map(current.live).set(pageIndex, report);
      const size = report.failed ? 'failed' : report.natural;
      // The same map while nothing new was learned: what was built from it stays good.
      const known = sameKnown(current.known.get(pageIndex), size)
        ? current.known
        : new Map(current.known).set(pageIndex, size);
      return { live, known };
    });
  }, []);

  return { ...reports, onReport };
}

/** A skip that stays the same function, for the pages that are not rendered again. */
export function useSkipPage(onAction: (action: 'next') => void): () => void {
  const onActionRef = useRef(onAction);
  useLayoutEffect(() => {
    onActionRef.current = onAction;
  });
  return useCallback(() => onActionRef.current('next'), []);
}

/** Changes whenever something on screen takes another size. */
export function describeShown(
  pages: readonly number[],
  live: ReadonlyMap<number, PageReport>,
  sizeOf: (pageIndex: number) => Size | null,
): string {
  return pages
    .map((page) => {
      const report = live.get(page);
      const size = sizeOf(page);
      if (report === undefined) return `${page}:?`;
      if (report.failed || size === null) return `${page}:failed`;
      const crop = report.crop;
      const cut = crop === null ? '' : `/${crop.left},${crop.top},${crop.right},${crop.bottom}`;
      return `${page}:${size.width}x${size.height}${cut}`;
    })
    .join(' ');
}

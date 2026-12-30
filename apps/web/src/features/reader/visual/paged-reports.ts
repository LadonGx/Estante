import { useCallback, useState } from 'react';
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
      const known = new Map(current.known).set(
        pageIndex,
        report.failed ? 'failed' : report.natural,
      );
      return { live, known };
    });
  }, []);

  return { ...reports, onReport };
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

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import type { LibraryEntry } from './queries';
import type { GridDensity } from './library-toolbar';
import type { WorkActions } from './work-card-menu';
import { WorkCard } from './work-card';
import { WorkListRow } from './work-list-row';
import styles from './library-grid.module.css';

export const FALLBACK_CONTAINER_WIDTH = 1024;
/** The 96px of a list row and the 8px under it. */
const LIST_ROW_HEIGHT = 104;
/** Narrower containers get the tighter gap of the phone layout. */
const NARROW_WIDTH = 640;

export interface GridLayoutMetrics {
  columns: number;
  gap: number;
  rowHeight: number;
}

/** Deterministic columns and row height from container width and density (keeps rows constant). */
export function computeGridLayout(width: number, density: GridDensity): GridLayoutMetrics {
  const safeWidth = width > 0 ? width : FALLBACK_CONTAINER_WIDTH;

  if (density === 'list') {
    return { columns: 1, gap: 0, rowHeight: LIST_ROW_HEIGHT };
  }

  const compact = density === 'compact';
  const gap = compact ? 12 : safeWidth < NARROW_WIDTH ? 14 : 20;
  const minCardWidth = compact ? 132 : 170;
  // As in `work-card.module.css`: the space above the text block plus the block.
  const footerHeight = compact ? 8 + 50 : 12 + 60;
  const rowGap = compact ? 16 : 24;

  const columns = Math.max(2, Math.floor((safeWidth + gap) / (minCardWidth + gap)));
  const cardWidth = (safeWidth - gap * (columns - 1)) / columns;
  const coverHeight = cardWidth * 1.5;
  const rowHeight = Math.ceil(coverHeight + footerHeight + rowGap);

  return { columns, gap, rowHeight };
}

export interface LibraryGridProps extends WorkActions {
  entries: LibraryEntry[];
  density: GridDensity;
  /** Changes when content above the grid may change height (e.g. strip visibility or categories). */
  scrollMarginKey?: string | number;
}

/** Distance from the top of the document (not `offsetParent`), required by `useWindowVirtualizer`. */
export function measureDocumentTop(node: Pick<HTMLElement, 'getBoundingClientRect'>): number {
  return Math.max(0, Math.round(node.getBoundingClientRect().top + window.scrollY));
}

export function LibraryGrid({
  entries,
  density,
  scrollMarginKey,
  ...actions
}: LibraryGridProps): ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(FALLBACK_CONTAINER_WIDTH);
  const [scrollMargin, setScrollMargin] = useState(0);

  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node) return;

    function measureContainer(): void {
      const current = containerRef.current;
      if (!current) return;
      if (current.clientWidth > 0) {
        setContainerWidth((prev) => (prev === current.clientWidth ? prev : current.clientWidth));
      }
      const nextScrollMargin = measureDocumentTop(current);
      setScrollMargin((prev) => (prev === nextScrollMargin ? prev : nextScrollMargin));
    }

    measureContainer();

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        measureContainer();
      });
      // Observe the grid plus its page section and document body so height changes above the grid
      // (continue-reading strip hiding/showing, tab wrapping) refresh `scrollMargin`.
      const targets = new Set<Element>([node]);
      const pageSection = node.closest('section');
      if (pageSection) targets.add(pageSection);
      if (document.body) targets.add(document.body);
      for (const target of targets) {
        observer.observe(target);
      }
    }

    window.addEventListener('resize', measureContainer);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measureContainer);
    };
  }, []);

  // Re-measure synchronously when the entry count or above-grid layout changes before paint.
  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const nextScrollMargin = measureDocumentTop(node);
    setScrollMargin((prev) => (prev === nextScrollMargin ? prev : nextScrollMargin));
  }, [entries.length, scrollMarginKey]);

  const layout = useMemo(
    () => computeGridLayout(containerWidth, density),
    [containerWidth, density],
  );
  const rowCount = Math.ceil(entries.length / layout.columns);

  const virtualizer = useWindowVirtualizer({
    count: rowCount,
    estimateSize: () => layout.rowHeight,
    overscan: 3,
    scrollMargin,
    initialRect: { width: FALLBACK_CONTAINER_WIDTH, height: 800 },
  });

  useLayoutEffect(() => {
    virtualizer.measure();
  }, [layout.rowHeight, layout.columns, virtualizer]);

  const virtualRows = virtualizer.getVirtualItems();

  return (
    <div ref={containerRef} className={styles.container}>
      <div className={styles.spacer} style={{ height: `${virtualizer.getTotalSize()}px` }}>
        {virtualRows.map((virtualRow) => {
          const startIndex = virtualRow.index * layout.columns;
          const rowEntries = entries.slice(startIndex, startIndex + layout.columns);
          const offsetY = virtualRow.start - virtualizer.options.scrollMargin;

          return (
            <div
              key={virtualRow.key}
              data-index={virtualRow.index}
              className={styles.virtualRow}
              style={{ transform: `translateY(${offsetY}px)` }}
            >
              {density === 'list' ? (
                rowEntries[0] ? (
                  <WorkListRow key={rowEntries[0].work.id} entry={rowEntries[0]} {...actions} />
                ) : null
              ) : (
                <div
                  className={styles.gridRow}
                  style={{
                    gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
                    gap: `${layout.gap}px`,
                  }}
                >
                  {rowEntries.map((entry) => (
                    <WorkCard key={entry.work.id} entry={entry} density={density} {...actions} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

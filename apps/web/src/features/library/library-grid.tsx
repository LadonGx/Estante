import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import type { LibraryEntry } from './queries';
import type { GridDensity } from './library-toolbar';
import { WorkCard } from './work-card';
import { WorkListRow } from './work-list-row';
import styles from './library-grid.module.css';

export const FALLBACK_CONTAINER_WIDTH = 1024;
const LIST_ROW_HEIGHT = 92;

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

  const gap = density === 'compact' ? 12 : 16;
  const minCardWidth = density === 'compact' ? 132 : 176;
  const footerHeight = density === 'compact' ? 44 : 52;
  const rowGap = density === 'compact' ? 14 : 20;

  const columns = Math.max(2, Math.floor((safeWidth + gap) / (minCardWidth + gap)));
  const cardWidth = (safeWidth - gap * (columns - 1)) / columns;
  const coverHeight = cardWidth * 1.5;
  const rowHeight = Math.ceil(coverHeight + footerHeight + rowGap);

  return { columns, gap, rowHeight };
}

export interface LibraryGridProps {
  entries: LibraryEntry[];
  density: GridDensity;
  /** Changes when content above the grid may change height (e.g. strip visibility or categories). */
  scrollMarginKey?: string | number;
  onOpenCategories: (entry: LibraryEntry) => void;
  onToggleRead: (entry: LibraryEntry, markAsRead: boolean) => void;
  onRequestDelete: (entry: LibraryEntry) => void;
}

/** Distance from the top of the document (not `offsetParent`), required by `useWindowVirtualizer`. */
export function measureDocumentTop(node: Pick<HTMLElement, 'getBoundingClientRect'>): number {
  return Math.max(0, Math.round(node.getBoundingClientRect().top + window.scrollY));
}

export function LibraryGrid({
  entries,
  density,
  scrollMarginKey,
  onOpenCategories,
  onToggleRead,
  onRequestDelete,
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
                  <WorkListRow
                    key={rowEntries[0].work.id}
                    entry={rowEntries[0]}
                    onOpenCategories={onOpenCategories}
                    onToggleRead={onToggleRead}
                    onRequestDelete={onRequestDelete}
                  />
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
                    <WorkCard
                      key={entry.work.id}
                      entry={entry}
                      density={density}
                      onOpenCategories={onOpenCategories}
                      onToggleRead={onToggleRead}
                      onRequestDelete={onRequestDelete}
                    />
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

import { useCallback, useEffect, useId, useRef } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import styles from './tabs.module.css';

export interface TabItem {
  id: string;
  label: string;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  'aria-label': string;
  idPrefix?: string;
  /** `headings` shows the tabs as section titles (work page). */
  variant?: 'pills' | 'headings';
}

/** Room left beside the tab brought into view, the same as the padding of the list. */
const EDGE = 4;

export function Tabs({
  items,
  value,
  onChange,
  'aria-label': ariaLabel,
  idPrefix,
  variant = 'pills',
}: TabsProps): ReactElement {
  const fallbackPrefix = useId();
  const prefix = idPrefix ?? fallbackPrefix;
  const listRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = items.findIndex((item) => item.id === value);
  const activeIndexRef = useRef(activeIndex);
  const revealedRef = useRef(false);

  /** Scrolls only the list: `scrollIntoView` would move the page too. */
  const revealSelected = useCallback((smooth: boolean): void => {
    const list = listRef.current;
    const tab = tabRefs.current[activeIndexRef.current];
    if (!list || !tab) return;
    const listRect = list.getBoundingClientRect();
    const tabRect = tab.getBoundingClientRect();
    const computed = window.getComputedStyle(list);
    const edgeStart = Number.parseFloat(computed.paddingLeft) || EDGE;
    const edgeEnd = Number.parseFloat(computed.paddingRight) || EDGE;
    const before = tabRect.left - (listRect.left + edgeStart);
    const after = tabRect.right - (listRect.right - edgeEnd);
    const delta = before < 0 ? before : after > 0 ? after : 0;
    if (delta === 0) return;
    const left = list.scrollLeft + delta;
    if (typeof list.scrollTo === 'function') {
      list.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
    } else {
      list.scrollLeft = left;
    }
  }, []);

  useEffect(() => {
    activeIndexRef.current = activeIndex;
    const smooth =
      revealedRef.current &&
      window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches === true;
    revealedRef.current = true;
    revealSelected(smooth);
  }, [value, activeIndex, items.length, revealSelected]);

  // A list inside a dialog has no size yet when it mounts.
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver !== 'function') return;
    let width = list.clientWidth;
    const observer = new ResizeObserver(() => {
      if (list.clientWidth === width) return;
      width = list.clientWidth;
      revealSelected(false);
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [revealSelected]);

  function focusAndSelect(nextIndex: number): void {
    const nextItem = items[nextIndex];
    if (!nextItem) return;
    onChange(nextItem.id);
    tabRefs.current[nextIndex]?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    if (items.length === 0) return;

    switch (event.key) {
      case 'ArrowRight': {
        event.preventDefault();
        focusAndSelect((index + 1) % items.length);
        break;
      }
      case 'ArrowLeft': {
        event.preventDefault();
        focusAndSelect((index - 1 + items.length) % items.length);
        break;
      }
      case 'Home': {
        event.preventDefault();
        focusAndSelect(0);
        break;
      }
      case 'End': {
        event.preventDefault();
        focusAndSelect(items.length - 1);
        break;
      }
      default:
        break;
    }
  }

  return (
    <div
      ref={listRef}
      className={variant === 'headings' ? `${styles.tablist} ${styles.headings}` : styles.tablist}
      role="tablist"
      aria-label={ariaLabel}
    >
      {items.map((item, index) => {
        const isSelected = item.id === value;
        const isTabbable = isSelected || (activeIndex === -1 && index === 0);

        return (
          <button
            key={item.id}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            id={`${prefix}-tab-${item.id}`}
            type="button"
            role="tab"
            className={styles.tab}
            aria-selected={isSelected}
            aria-controls={`${prefix}-panel-${item.id}`}
            tabIndex={isTabbable ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

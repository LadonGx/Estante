import { useId, useRef } from 'react';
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
}

export function Tabs({
  items,
  value,
  onChange,
  'aria-label': ariaLabel,
  idPrefix,
}: TabsProps): ReactElement {
  const fallbackPrefix = useId();
  const prefix = idPrefix ?? fallbackPrefix;
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = items.findIndex((item) => item.id === value);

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
    <div className={styles.tablist} role="tablist" aria-label={ariaLabel}>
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

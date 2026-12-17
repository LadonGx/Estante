import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement, ReactNode } from 'react';
import { IconChevronDown } from './icons';
import styles from './menu.module.css';

export interface MenuItem {
  id: string;
  label: string;
  onSelect: () => void;
  /** Destructive item: rendered in the warning color. */
  danger?: boolean;
}

export interface MenuProps {
  label: string;
  items: MenuItem[];
  align?: 'start' | 'end';
  /** When set, the trigger is icon-only (accessible name = `label`) and has no chevron. */
  triggerIcon?: ReactNode;
}

export function Menu({ label, items, align = 'start', triggerIcon }: MenuProps): ReactElement {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const triggerId = useId();
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    const focusIndex = pendingFocusIndexRef.current;
    if (focusIndex !== null) {
      pendingFocusIndexRef.current = null;
      itemRefs.current[focusIndex]?.focus();
    }

    function handlePointerDown(event: PointerEvent): void {
      const target = event.target;
      if (target instanceof Node && rootRef.current && !rootRef.current.contains(target)) {
        setOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [open]);

  function openWithFocus(index: number): void {
    if (items.length === 0) {
      setOpen(true);
      return;
    }
    const clampedIndex = Math.max(0, Math.min(items.length - 1, index));
    if (open) {
      itemRefs.current[clampedIndex]?.focus();
      return;
    }
    pendingFocusIndexRef.current = clampedIndex;
    setOpen(true);
  }

  function closeMenu(returnFocus: boolean): void {
    pendingFocusIndexRef.current = null;
    setOpen(false);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }

  function selectItem(item: MenuItem): void {
    closeMenu(false);
    item.onSelect();
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    switch (event.key) {
      case 'Enter':
      case ' ': {
        event.preventDefault();
        if (open) {
          closeMenu(false);
        } else {
          openWithFocus(0);
        }
        break;
      }
      case 'ArrowDown': {
        event.preventDefault();
        openWithFocus(0);
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        openWithFocus(items.length - 1);
        break;
      }
      case 'Escape': {
        if (open) {
          event.preventDefault();
          event.stopPropagation();
          closeMenu(false);
        }
        break;
      }
      case 'Tab': {
        if (open) {
          closeMenu(false);
        }
        break;
      }
      default:
        break;
    }
  }

  function handleItemKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const count = items.length;
    if (count === 0) return;

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        itemRefs.current[(index + 1) % count]?.focus();
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        itemRefs.current[(index - 1 + count) % count]?.focus();
        break;
      }
      case 'Home': {
        event.preventDefault();
        itemRefs.current[0]?.focus();
        break;
      }
      case 'End': {
        event.preventDefault();
        itemRefs.current[count - 1]?.focus();
        break;
      }
      case 'Enter':
      case ' ': {
        event.preventDefault();
        const item = items[index];
        if (item) {
          selectItem(item);
        }
        break;
      }
      case 'Escape': {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
        break;
      }
      case 'Tab': {
        closeMenu(false);
        break;
      }
      default:
        break;
    }
  }

  return (
    <div ref={rootRef} className={styles.root}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={triggerIcon ? `${styles.trigger} ${styles.iconTrigger}` : styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={triggerIcon ? label : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
      >
        {triggerIcon ? (
          <span className={styles.triggerIcon}>{triggerIcon}</span>
        ) : (
          <>
            <span>{label}</span>
            <span className={styles.chevron}>
              <IconChevronDown size={16} />
            </span>
          </>
        )}
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          className={`${styles.menu} ${styles[align]}`}
        >
          {items.map((item, index) => (
            <button
              key={item.id}
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={[styles.item, item.danger ? styles.danger : undefined]
                .filter(Boolean)
                .join(' ')}
              onClick={() => selectItem(item)}
              onKeyDown={(event) => handleItemKeyDown(event, index)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

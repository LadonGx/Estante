import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, ReactElement, ReactNode, SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { SHEET_QUERY, useMediaQuery } from '../app/use-media-query';
import { IconChevronDown } from './icons';
import { placeMenu } from './menu-position';
import styles from './menu.module.css';
import { topModalDialog } from './modal-stack';
import { Sheet } from './sheet';

export interface MenuItem {
  id: string;
  label: string;
  onSelect: () => void;
  /** Destructive item: rendered in the warning color. */
  danger?: boolean;
  /** Shown in the sheet form only. */
  icon?: ReactNode;
  /** A line above the item, in the popover form. */
  separatorBefore?: boolean;
}

export interface MenuProps {
  label: string;
  items: MenuItem[];
  align?: 'start' | 'end';
  /** When set, the trigger is icon-only (accessible name = `label`) and has no chevron. */
  triggerIcon?: ReactNode;
  /** When set, the items open in a bottom sheet with this header where the design asks for one. */
  sheet?: { title: string; subtitle?: string; media?: ReactNode };
}

type MenuForm = 'popover' | 'sheet';

/** `host` is taken when the menu opens: later, the menu's own sheet would be the top dialog. */
interface OpenMenu {
  form: MenuForm;
  host: Element;
}

function stopPropagation(event: SyntheticEvent): void {
  event.stopPropagation();
}

/** A portal still bubbles React events to the card or link around the trigger: stop them here. */
const ISOLATED = {
  onClick: stopPropagation,
  onDoubleClick: stopPropagation,
  onContextMenu: stopPropagation,
  onKeyDown: stopPropagation,
  onKeyUp: stopPropagation,
  onPointerDown: stopPropagation,
  onPointerUp: stopPropagation,
  onMouseDown: stopPropagation,
  onMouseUp: stopPropagation,
  onTouchStart: stopPropagation,
  onTouchEnd: stopPropagation,
};

/** A press on the padding or on a separator would drop the focus, and with it the keyboard. */
function keepFocus(event: MouseEvent<HTMLDivElement>): void {
  event.stopPropagation();
  event.preventDefault();
}

export function Menu({
  label,
  items,
  align = 'start',
  triggerIcon,
  sheet,
}: MenuProps): ReactElement {
  const [openMenu, setOpenMenu] = useState<OpenMenu | null>(null);
  const sheetViewport = useMediaQuery(SHEET_QUERY);
  const form: MenuForm = sheet !== undefined && sheetViewport ? 'sheet' : 'popover';
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const pendingItemRef = useRef<MenuItem | null>(null);
  const triggerId = useId();
  const menuId = useId();

  // The window changed between the two forms: close instead of moving an open menu.
  if (openMenu !== null && openMenu.form !== form) {
    setOpenMenu(null);
  }

  const open = openMenu !== null;
  const popoverOpen = openMenu?.form === 'popover';

  const focusTrigger = useCallback((): void => {
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  // Every render: the items, and with them the size of the list, may change while it is open.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const trigger = triggerRef.current;
    if (!menu || !trigger) return;

    const position = placeMenu(
      trigger.getBoundingClientRect(),
      {
        width: menu.offsetWidth,
        // The full height, even when `max-height` already limits the box.
        height: menu.scrollHeight + (menu.offsetHeight - menu.clientHeight),
      },
      {
        width: document.documentElement.clientWidth || window.innerWidth,
        height: document.documentElement.clientHeight || window.innerHeight,
      },
      align,
    );
    menu.style.left = `${position.left}px`;
    menu.style.top = `${position.top}px`;
    menu.style.maxHeight = position.maxHeight === null ? '' : `${position.maxHeight}px`;
  });

  useEffect(() => {
    if (!popoverOpen) return;

    const focusIndex = pendingFocusIndexRef.current;
    if (focusIndex !== null) {
      pendingFocusIndexRef.current = null;
      itemRefs.current[focusIndex]?.focus();
    }

    function contains(target: EventTarget | null): boolean {
      return target instanceof Node && menuRef.current?.contains(target) === true;
    }

    function handlePointerDown(event: PointerEvent): void {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target) && !contains(target)) {
        setOpenMenu(null);
      }
    }

    // The list does not follow its trigger: close it when something moves.
    function close(): void {
      if (contains(document.activeElement)) focusTrigger();
      setOpenMenu(null);
    }

    // A scroll made just before the menu opened (the trigger brought into view) is only reported
    // afterwards, but always before the first frame.
    let placed = false;
    const frame = requestAnimationFrame(() => {
      placed = true;
    });

    function handleScroll(event: Event): void {
      if (placed && !contains(event.target)) close();
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', close);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [popoverOpen, focusTrigger]);

  // An item of the sheet runs once the sheet is gone: until then the trigger is inert and cannot
  // take the focus, and the closing sheet would take it from whatever the item opens. The sheet's
  // cleanup runs before this effect.
  useEffect(() => {
    if (open) return;
    const item = pendingItemRef.current;
    if (!item) return;
    pendingItemRef.current = null;
    focusTrigger();
    item.onSelect();
  }, [open, focusTrigger]);

  function openWith(): void {
    // Not every browser focuses a clicked button, and the focus has to come back here.
    focusTrigger();
    setOpenMenu({ form, host: topModalDialog() ?? document.body });
  }

  function openWithFocus(index: number): void {
    if (items.length === 0) {
      openWith();
      return;
    }
    const clampedIndex = Math.max(0, Math.min(items.length - 1, index));
    if (open) {
      itemRefs.current[clampedIndex]?.focus();
      return;
    }
    pendingFocusIndexRef.current = clampedIndex;
    openWith();
  }

  function closeMenu(returnFocus: boolean): void {
    pendingFocusIndexRef.current = null;
    setOpenMenu(null);
    if (returnFocus) {
      focusTrigger();
    }
  }

  function selectItem(item: MenuItem): void {
    if (openMenu?.form === 'sheet') {
      pendingItemRef.current = item;
      setOpenMenu(null);
      return;
    }
    // The trigger takes the focus first, so a dialog opened by the item gives it back there.
    closeMenu(true);
    item.onSelect();
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    // In the sheet form the trigger is a plain button: the sheet handles the keyboard.
    if (form === 'sheet') return;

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
        // No `preventDefault`: Tab then moves on from the trigger, not from the end of the page.
        closeMenu(true);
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
        aria-haspopup={form === 'sheet' ? 'dialog' : 'menu'}
        aria-expanded={open}
        aria-controls={popoverOpen ? menuId : undefined}
        aria-label={triggerIcon ? label : undefined}
        onClick={() => (open ? closeMenu(false) : openWith())}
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

      {openMenu?.form === 'popover' &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-labelledby={triggerId}
            className={styles.menu}
            {...ISOLATED}
            onMouseDown={keepFocus}
          >
            {items.map((item, index) => (
              <div key={item.id} role="none" className={styles.entry}>
                {item.separatorBefore === true && (
                  <div role="separator" className={styles.separator} />
                )}
                <button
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
              </div>
            ))}
          </div>,
          openMenu.host,
        )}
      {openMenu?.form === 'sheet' &&
        sheet !== undefined &&
        createPortal(
          <div className={styles.sheetHost} {...ISOLATED}>
            <Sheet
              open
              onClose={() => setOpenMenu(null)}
              title={sheet.title}
              subtitle={sheet.subtitle}
              media={sheet.media}
            >
              <div className={styles.rows}>
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={[styles.row, item.danger ? styles.danger : undefined]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => selectItem(item)}
                  >
                    <span className={styles.rowIcon} aria-hidden="true">
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </Sheet>
          </div>,
          openMenu.host,
        )}
    </div>
  );
}

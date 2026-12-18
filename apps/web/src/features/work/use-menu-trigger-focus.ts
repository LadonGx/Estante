import { useCallback, useRef } from 'react';
import type { RefObject } from 'react';

export interface MenuTriggerFocus {
  /** Put on the element that wraps the `Menu`. */
  slotRef: RefObject<HTMLDivElement | null>;
  /** Wraps a menu item action so focus goes back to the `⋮` trigger first. */
  withTriggerFocus: (action: () => void) => () => void;
}

/**
 * `Menu` (ui, reused unchanged) unmounts its items when one is chosen without moving focus, so
 * keyboard focus would fall to `document.body`. Focusing the trigger before the action keeps the
 * user's place, and a `Dialog` opened by the action restores focus to it when it closes.
 */
export function useMenuTriggerFocus(): MenuTriggerFocus {
  const slotRef = useRef<HTMLDivElement | null>(null);

  const withTriggerFocus = useCallback(
    (action: () => void) => (): void => {
      slotRef.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')?.focus();
      action();
    },
    [],
  );

  return { slotRef, withTriggerFocus };
}

import { useCallback, useSyncExternalStore } from 'react';

export const DESKTOP_QUERY = '(min-width: 768px)';
/** "Sheet or not" of the design: a narrow window, or a short one lying down. */
export const SHEET_QUERY = '(max-width: 767px), (max-height: 499px) and (orientation: landscape)';

interface MediaQueryEntry {
  matchMedia: typeof window.matchMedia;
  list: MediaQueryList;
  listeners: Set<() => void>;
  onChange: () => void;
}

/** One shared `matchMedia` listener per query string, removed with the last subscriber. */
const entries = new Map<string, MediaQueryEntry>();

function getOrCreateEntry(query: string): MediaQueryEntry | null {
  if (typeof window.matchMedia !== 'function') return null;
  const existing = entries.get(query);
  if (existing && existing.matchMedia === window.matchMedia) return existing;

  if (existing) {
    existing.list.removeEventListener('change', existing.onChange);
    entries.delete(query);
  }

  const list = window.matchMedia(query);
  const listeners = new Set<() => void>();
  const onChange = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };
  list.addEventListener('change', onChange);
  const entry: MediaQueryEntry = { matchMedia: window.matchMedia, list, listeners, onChange };
  entries.set(query, entry);
  return entry;
}

function matches(query: string): boolean {
  if (typeof window.matchMedia !== 'function') return false;
  const existing = entries.get(query);
  if (existing && existing.matchMedia === window.matchMedia) {
    return existing.list.matches;
  }
  return window.matchMedia(query).matches;
}

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const entry = getOrCreateEntry(query);
      if (!entry) return () => {};
      entry.listeners.add(onChange);
      return () => {
        entry.listeners.delete(onChange);
        if (entry.listeners.size === 0) {
          entry.list.removeEventListener('change', entry.onChange);
          if (entries.get(query) === entry) {
            entries.delete(query);
          }
        }
      };
    },
    [query],
  );

  return useSyncExternalStore(subscribe, () => matches(query));
}

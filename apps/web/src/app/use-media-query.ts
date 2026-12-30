import { useCallback, useSyncExternalStore } from 'react';

export const DESKTOP_QUERY = '(min-width: 768px)';
/** "Sheet or not" of the design: a narrow window, or a short one lying down. */
export const SHEET_QUERY = '(max-width: 767px), (max-height: 499px) and (orientation: landscape)';
export const PHONE_LANDSCAPE_QUERY = '(max-height: 499px) and (orientation: landscape)';
/** Strictly wider than tall: the only windows that show two pages side by side. */
export const LANDSCAPE_QUERY = '(orientation: landscape)';
/** A finger can reach the page, also on a computer with a touch screen. */
export const TOUCH_QUERY = '(any-pointer: coarse)';
/** Touch is all there is: texts say "toque" and leave the keyboard out. */
export const TOUCH_ONLY_QUERY = '(hover: none) and (pointer: coarse)';
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
export const READER_DESKTOP_QUERY = '(min-width: 1024px) and (min-height: 500px)';

export type ReaderLayout = 'desktop' | 'tablet' | 'phone-landscape' | 'phone';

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

/** The reader layout of a window; a phone lying down wins over every other match. */
export function readerLayoutOf(matches: {
  phoneLandscape: boolean;
  desktop: boolean;
  wide: boolean;
}): ReaderLayout {
  if (matches.phoneLandscape) return 'phone-landscape';
  if (matches.desktop) return 'desktop';
  return matches.wide ? 'tablet' : 'phone';
}

export function useReaderLayout(): ReaderLayout {
  const phoneLandscape = useMediaQuery(PHONE_LANDSCAPE_QUERY);
  const desktop = useMediaQuery(READER_DESKTOP_QUERY);
  const wide = useMediaQuery(DESKTOP_QUERY);
  return readerLayoutOf({ phoneLandscape, desktop, wide });
}

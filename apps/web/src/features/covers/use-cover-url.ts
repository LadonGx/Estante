import { useEffect, useState } from 'react';
import { getFileStore } from '../../data/file-store';

interface CoverCacheEntry {
  url: string | null;
  refs: number;
  promise: Promise<string | null>;
}

const cache = new Map<string, CoverCacheEntry>();

function acquireCoverUrl(key: string): CoverCacheEntry {
  const existing = cache.get(key);
  if (existing) {
    existing.refs += 1;
    return existing;
  }

  const entry: CoverCacheEntry = {
    url: null,
    refs: 1,
    promise: Promise.resolve(null),
  };

  entry.promise = getFileStore()
    .get(key)
    .then((file) => {
      if (entry.refs <= 0 || cache.get(key) !== entry) {
        return null;
      }
      const url = URL.createObjectURL(file);
      entry.url = url;
      return url;
    })
    .catch(() => null);

  cache.set(key, entry);
  return entry;
}

function releaseCoverUrl(key: string, entry: CoverCacheEntry): void {
  entry.refs -= 1;
  if (entry.refs > 0) return;

  if (cache.get(key) === entry) {
    cache.delete(key);
  }
  if (entry.url !== null) {
    URL.revokeObjectURL(entry.url);
    entry.url = null;
  }
}

export function useCoverUrl(coverKey: string | null, enabled = true): string | null {
  const [resolved, setResolved] = useState<{ key: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!coverKey || !enabled) return;

    let active = true;
    const entry = acquireCoverUrl(coverKey);

    void entry.promise.then((url) => {
      if (active) {
        setResolved({ key: coverKey, url });
      }
    });

    return () => {
      active = false;
      releaseCoverUrl(coverKey, entry);
    };
  }, [coverKey, enabled]);

  if (!coverKey || !enabled) return null;
  if (resolved && resolved.key === coverKey) return resolved.url;
  return null;
}

/** Test-only helper: revokes any remaining object URLs and clears the module cache. */
export function resetCoverUrlCacheForTests(): void {
  for (const entry of cache.values()) {
    if (entry.url !== null) {
      URL.revokeObjectURL(entry.url);
      entry.url = null;
    }
    entry.refs = 0;
  }
  cache.clear();
}

let persistRequest: Promise<boolean> | null = null;

/**
 * Asks the browser to make storage persistent (OPFS data survives eviction). Called before the
 * first import. `persist()` is requested at most once per app session.
 * Returns whether storage is persistent; `false` when the API is missing or the request fails.
 */
export async function ensurePersistentStorage(): Promise<boolean> {
  const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
  if (!storage || typeof storage.persist !== 'function') return false;

  try {
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return true;
  } catch {
    // Fall through and ask anyway.
  }

  persistRequest ??= storage.persist().catch(() => false);
  return persistRequest;
}

/** Test helper: forgets the per-session request so each test starts fresh. */
export function resetPersistentStorageRequestForTests(): void {
  persistRequest = null;
}

import { db } from '../db';

/**
 * `blocked`: another tab holds the old version. `outdated`: a newer version took over the database,
 * so this tab can no longer save. `failed`: opening was rejected and can be tried again.
 */
export type DatabaseStatus = 'opening' | 'blocked' | 'ready' | 'outdated' | 'failed';

let status: DatabaseStatus = 'opening';
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setStatus(next: DatabaseStatus): void {
  if (next === status) return;
  status = next;
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (error) {
      console.error('Database status listener failed', error);
    }
  }
}

db.on('blocked', () => {
  // Deleting the database (tests only) also reports `blocked`: only an `open()` in progress counts.
  if (pending !== null && status === 'opening') setStatus('blocked');
});

db.on('versionchange', () => {
  // `close()` also turns auto-open off. Returning false keeps Dexie's own handler, which would
  // turn it back on, from running.
  db.close();
  setStatus('outdated');
  return false;
});

async function openOnce(): Promise<void> {
  // Only a retry goes back to `opening`: a `blocked` already reported must not be hidden.
  if (status === 'failed') setStatus('opening');
  try {
    await db.open();
  } catch (error) {
    // Nothing is deleted or recreated: the library stays as it is for the next try.
    console.error('Could not open the database', error);
    if (status !== 'outdated') setStatus('failed');
    return;
  }
  if (status !== 'outdated') setStatus('ready');
}

export const databaseRepo = {
  /** Opens the database. Never rejects: the result is the status. */
  open(): Promise<void> {
    if (status === 'ready' || status === 'outdated') return Promise.resolve();
    pending ??= openOnce().finally(() => {
      pending = null;
    });
    return pending;
  },

  getStatus(): DatabaseStatus {
    return status;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

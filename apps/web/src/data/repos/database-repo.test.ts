import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultWorkFields } from '@estante/shared';
import type { DatabaseStatus } from './database-repo';
import { openStubbornConnection, readRawTables, seedVersion1, v1Work } from './version1-fixtures';

/** A tab that has just loaded: the status lives in the module. */
async function load() {
  vi.resetModules();
  const { databaseRepo } = await import('./database-repo');
  const { db } = await import('../db');
  const { workRepo } = await import('./work-repo');
  const statuses: DatabaseStatus[] = [];
  databaseRepo.subscribe(() => statuses.push(databaseRepo.getStatus()));
  opened.push(() => db.close());
  return { databaseRepo, db, workRepo, statuses };
}

type Loaded = Awaited<ReturnType<typeof load>>;

/** Closed after each test, so the next one can delete the database. */
const opened: (() => void)[] = [];

function reaches({ databaseRepo }: Loaded, status: DatabaseStatus): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = databaseRepo.subscribe(() => {
      if (databaseRepo.getStatus() !== status) return;
      unsubscribe();
      resolve();
    });
  });
}

/** Opens version 3 (native 30) from a second connection, as a newer app in another tab would. */
async function openNewerVersion(): Promise<void> {
  // Only resolves when this tab's connection lets go.
  const newer = await openStubbornConnection(30);
  opened.push(() => newer.close());
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase('estante');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of opened.splice(0)) close();
  await deleteDatabase();
});

describe('databaseRepo', () => {
  it('goes from opening to ready, and opening again changes nothing', async () => {
    const tab = await load();
    expect(tab.databaseRepo.getStatus()).toBe('opening');

    await tab.databaseRepo.open();
    expect(tab.databaseRepo.getStatus()).toBe('ready');
    const open = vi.spyOn(tab.db, 'open');
    await tab.databaseRepo.open();

    expect(open).not.toHaveBeenCalled();
    expect(tab.statuses).toEqual(['ready']);
  });

  it('opens once when called twice at once', async () => {
    const tab = await load();
    const open = vi.spyOn(tab.db, 'open');

    await Promise.all([tab.databaseRepo.open(), tab.databaseRepo.open()]);

    expect(open).toHaveBeenCalledTimes(1);
    expect(tab.statuses).toEqual(['ready']);
  });

  it('is blocked by a tab that keeps the old version, and continues when it closes', async () => {
    const work = v1Work();
    await seedVersion1({ works: [work] });
    const oldTab = await openStubbornConnection();
    opened.push(() => oldTab.close());
    const tab = await load();
    const blocked = reaches(tab, 'blocked');

    const opening = tab.databaseRepo.open();
    await blocked;
    oldTab.close();
    await opening;

    expect(tab.statuses).toEqual(['blocked', 'ready']);
    expect((await readRawTables()).works).toEqual([{ ...work, ...defaultWorkFields() }]);
  });

  it('ignores a blocked deletion, which is not an open in progress', async () => {
    await seedVersion1({ works: [v1Work()] });
    const oldTab = await openStubbornConnection();
    opened.push(() => oldTab.close());
    const tab = await load();
    const blocked = new Promise<void>((resolve) => tab.db.on('blocked', () => resolve()));

    const deletion = tab.db.delete();
    await blocked;
    expect(tab.databaseRepo.getStatus()).toBe('opening');
    oldTab.close();
    await deletion;

    await tab.databaseRepo.open();
    expect(tab.statuses).toEqual(['ready']);
  });

  it('is outdated when a newer version opens, and never reopens the database', async () => {
    const tab = await load();
    await tab.databaseRepo.open();

    await openNewerVersion();

    expect(tab.databaseRepo.getStatus()).toBe('outdated');
    await expect(tab.workRepo.list()).rejects.toMatchObject({ name: 'DatabaseClosedError' });
    await expect(tab.workRepo.update(v1Work().id, { title: 'x' })).rejects.toMatchObject({
      name: 'DatabaseClosedError',
    });
    await tab.databaseRepo.open();
    expect(tab.databaseRepo.getStatus()).toBe('outdated');
    expect(tab.db.isOpen()).toBe(false);
    expect(tab.statuses).toEqual(['ready', 'outdated']);
  });

  it.each(['resolves', 'rejects'] as const)(
    'stays outdated when the pending open %s late',
    async (outcome) => {
      const tab = await load();
      const realOpen = tab.db.open.bind(tab.db);
      const connected = deferred();
      const release = deferred();
      vi.spyOn(tab.db, 'open').mockImplementation(() => {
        const late = async () => {
          await realOpen();
          connected.resolve();
          await release.promise;
          return tab.db;
        };
        return late() as unknown as ReturnType<typeof realOpen>;
      });
      vi.spyOn(console, 'error').mockImplementation(() => {});

      const opening = tab.databaseRepo.open();
      await connected.promise;
      await openNewerVersion();
      if (outcome === 'resolves') release.resolve();
      else release.reject(new Error('late failure'));
      await opening;

      expect(tab.statuses).toEqual(['outdated']);
    },
  );

  it('stays outdated when the newer version arrives before the open has finished', async () => {
    const tab = await load();
    const ready = deferred();
    const release = deferred();
    tab.db.on('ready', () => {
      ready.resolve();
      return release.promise;
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const opening = tab.databaseRepo.open();
    await ready.promise;
    await openNewerVersion();
    release.resolve();
    await opening;

    expect(tab.statuses).toEqual(['outdated']);
    expect(tab.db.isOpen()).toBe(false);
  });

  it('fails without rejecting, and tries again from failed', async () => {
    await seedVersion1({ works: [v1Work()] });
    const tab = await load();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
      throw new Error('no storage');
    });

    await expect(tab.databaseRepo.open()).resolves.toBeUndefined();
    expect(tab.databaseRepo.getStatus()).toBe('failed');
    expect(error).toHaveBeenCalled();
    await tab.databaseRepo.open();

    expect(tab.statuses).toEqual(['failed', 'opening', 'ready']);
  });

  it('keeps the version 1 library when the upgrade itself fails, and upgrades on retry', async () => {
    const work = v1Work();
    await seedVersion1({ works: [work] });
    const tab = await load();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Listing the keys is outside the per-row isolation: the whole upgrade fails.
    vi.spyOn(IDBObjectStore.prototype, 'getAllKeys').mockImplementationOnce(() => {
      // Not `UnknownError`: Dexie retries that one by itself.
      throw new DOMException('x', 'DataError');
    });

    await tab.databaseRepo.open();
    expect(tab.databaseRepo.getStatus()).toBe('failed');
    const untouched = await openStubbornConnection();
    expect(untouched.version).toBe(10);
    untouched.close();
    expect((await readRawTables()).works).toEqual([work]);
    await tab.databaseRepo.open();

    expect(tab.databaseRepo.getStatus()).toBe('ready');
    expect((await readRawTables()).works).toEqual([{ ...work, ...defaultWorkFields() }]);
  });

  it('keeps calling the other listeners when one throws, and stops after unsubscribing', async () => {
    const tab = await load();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    tab.databaseRepo.subscribe(() => {
      throw new Error('broken listener');
    });
    const removed = vi.fn();
    tab.databaseRepo.subscribe(removed)();
    const last = vi.fn();
    tab.databaseRepo.subscribe(last);

    await tab.databaseRepo.open();

    expect(last).toHaveBeenCalledTimes(1);
    expect(removed).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
  });
});

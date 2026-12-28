import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { RouterProvider } from 'react-router';
import type { ReactElement } from 'react';
import { initAppSettings } from '../data/app-settings-init';
import { isOpfsAvailable } from '../data/file-store';
import { databaseRepo, type DatabaseStatus } from '../data/repos';
import { ToastProvider } from '../ui';
import { AppErrorBoundary } from './app-error-boundary';
import { DatabaseScreen } from './database-screen';
import { FileDrop } from './file-drop';
import { ImportToast } from './import-toast';
import { PwaUpdatePrompt } from './pwa-update-prompt';
import { createAppRouter } from './router';
import { UnsupportedBrowser } from './unsupported-browser';
import styles from './app.module.css';

const router = createAppRouter();

type OpfsStatus = 'pending' | 'supported' | 'unsupported';

export interface DatabaseOpener {
  open: () => Promise<void>;
  getStatus: () => DatabaseStatus;
  subscribe: (listener: () => void) => () => void;
}

export interface AppProps {
  /** Replaces `isOpfsAvailable` in tests (jsdom has no OPFS). */
  checkOpfs?: () => Promise<boolean>;
  /** Replaces `databaseRepo` in tests. */
  database?: DatabaseOpener;
  /** Replaces `initAppSettings` in tests. */
  initSettings?: () => Promise<void>;
  /** Replaces `window.location.reload()` in tests. */
  onReload?: () => void;
}

function DatabaseGate({
  database,
  initSettings,
  onReload,
}: {
  database: DatabaseOpener;
  initSettings: () => Promise<void>;
  onReload?: () => void;
}): ReactElement {
  const status = useSyncExternalStore(database.subscribe, database.getStatus, database.getStatus);
  const [settledFor, setSettledFor] = useState<DatabaseOpener | null>(null);
  const settingsSettled = settledFor === database;
  const openedForRef = useRef<DatabaseOpener | null>(null);
  const initRef = useRef<{
    fn: () => Promise<void>;
    database: DatabaseOpener;
    promise: Promise<void>;
  } | null>(null);

  useEffect(() => {
    // StrictMode runs effects twice: keep the first open call per database instance.
    if (openedForRef.current === database) return;
    openedForRef.current = database;
    void database.open();
  }, [database]);

  useEffect(() => {
    if (status !== 'ready' || settingsSettled) return;

    let active = true;
    // Reuse the in-flight promise across StrictMode's double effect so settings initialize once.
    if (
      initRef.current === null ||
      initRef.current.fn !== initSettings ||
      initRef.current.database !== database
    ) {
      initRef.current = {
        fn: initSettings,
        database,
        promise: initSettings().catch((error: unknown) => {
          console.error('Could not initialize settings', error);
        }),
      };
    }

    void initRef.current.promise.then(() => {
      if (active) setSettledFor(database);
    });

    return () => {
      active = false;
    };
  }, [status, settingsSettled, initSettings, database]);

  if (status === 'blocked' || status === 'outdated' || status === 'failed') {
    return (
      <DatabaseScreen status={status} onRetry={() => void database.open()} onReload={onReload} />
    );
  }

  if (status === 'opening' || !settingsSettled) {
    return <div className={styles.pending} aria-busy="true" />;
  }

  return (
    <>
      <RouterProvider router={router} />
      <ImportToast router={router} />
    </>
  );
}

function AppContent({
  checkOpfs = isOpfsAvailable,
  database = databaseRepo,
  initSettings = initAppSettings,
  onReload,
}: AppProps): ReactElement {
  const [opfsStatus, setOpfsStatus] = useState<OpfsStatus>('pending');
  const opfsRef = useRef<{ fn: () => Promise<boolean>; promise: Promise<boolean> } | null>(null);

  useEffect(() => {
    let active = true;
    // Reuse the in-flight check across StrictMode's double effect without updating after unmount.
    if (opfsRef.current === null || opfsRef.current.fn !== checkOpfs) {
      opfsRef.current = {
        fn: checkOpfs,
        promise: checkOpfs().catch(() => false),
      };
    }
    void opfsRef.current.promise.then((supported) => {
      if (active) setOpfsStatus(supported ? 'supported' : 'unsupported');
    });
    return () => {
      active = false;
    };
  }, [checkOpfs]);

  if (opfsStatus === 'pending') {
    return <div className={styles.pending} aria-busy="true" />;
  }

  if (opfsStatus === 'unsupported') {
    return <UnsupportedBrowser />;
  }

  // ToastProvider and PwaUpdatePrompt stay mounted across every database status so the update
  // notice survives errors and never remounts when status changes.
  return (
    <ToastProvider>
      <DatabaseGate database={database} initSettings={initSettings} onReload={onReload} />
      <PwaUpdatePrompt />
    </ToastProvider>
  );
}

/**
 * Mounts the app only when the browser can store files (OPFS) and the database is open. While
 * OPFS or the database are opening, a bare `--bg` screen avoids a flash of the app or of a notice.
 */
export function App(props: AppProps = {}): ReactElement {
  return (
    <FileDrop>
      <AppErrorBoundary onReload={props.onReload}>
        <AppContent {...props} />
      </AppErrorBoundary>
    </FileDrop>
  );
}

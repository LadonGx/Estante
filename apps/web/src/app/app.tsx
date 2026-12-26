import { useEffect, useState } from 'react';
import { RouterProvider } from 'react-router';
import type { ReactElement } from 'react';
import { isOpfsAvailable } from '../data/file-store';
import { ToastProvider } from '../ui';
import { AppErrorBoundary } from './app-error-boundary';
import { ImportToast } from './import-toast';
import { PwaUpdatePrompt } from './pwa-update-prompt';
import { createAppRouter } from './router';
import { UnsupportedBrowser } from './unsupported-browser';
import styles from './app.module.css';

const router = createAppRouter();

type OpfsStatus = 'pending' | 'supported' | 'unsupported';

export interface AppProps {
  /** Replaces `isOpfsAvailable` in tests (jsdom has no OPFS). */
  checkOpfs?: () => Promise<boolean>;
}

function AppContent({ checkOpfs = isOpfsAvailable }: AppProps): ReactElement {
  const [status, setStatus] = useState<OpfsStatus>('pending');

  useEffect(() => {
    let active = true;
    // StrictMode mounts twice: the first run is cleaned up before its result arrives.
    checkOpfs()
      .then((supported) => {
        if (active) setStatus(supported ? 'supported' : 'unsupported');
      })
      .catch(() => {
        if (active) setStatus('unsupported');
      });
    return () => {
      active = false;
    };
  }, [checkOpfs]);

  if (status === 'pending') {
    return <div className={styles.pending} aria-busy="true" />;
  }

  if (status === 'unsupported') {
    return <UnsupportedBrowser />;
  }

  return (
    <ToastProvider>
      <RouterProvider router={router} />
      <ImportToast router={router} />
      <PwaUpdatePrompt />
    </ToastProvider>
  );
}

/**
 * Mounts the app only when the browser can store files (OPFS). The check runs once; while it is
 * pending a bare `--bg` screen avoids a flash of the app or of the notice.
 */
export function App(props: AppProps = {}): ReactElement {
  return (
    <AppErrorBoundary>
      <AppContent {...props} />
    </AppErrorBoundary>
  );
}

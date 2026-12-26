import { Component } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { APP_ERROR_LABELS } from '../constants/labels';
import { Button, IconAlert } from '../ui';
import styles from './app-error-boundary.module.css';

export interface AppErrorFallbackProps {
  /** Defaults to `window.location.reload()`; tests inject a spy. */
  onReload?: () => void;
}

function defaultReload(): void {
  window.location.reload();
}

/**
 * Full-screen error fallback without technical details or dependency on `ToastProvider` or app
 * layouts. Shared by the root React ErrorBoundary and React Router route `errorElement`s.
 */
export function AppErrorFallback({
  onReload = defaultReload,
}: AppErrorFallbackProps): ReactElement {
  return (
    <main className={styles.screen}>
      <div className={styles.content}>
        <IconAlert size={48} className={styles.icon} />
        <h1 className={styles.title}>{APP_ERROR_LABELS.title}</h1>
        <Button variant="primary" onClick={onReload}>
          {APP_ERROR_LABELS.reload}
        </Button>
      </div>
    </main>
  );
}

export interface AppErrorBoundaryProps {
  children: ReactNode;
  onReload?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

/** Catches uncaught render errors outside or above the router without showing technical text. */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(): void {
    // Intentionally silent on screen: the fallback offers a full reload.
  }

  override render(): ReactNode {
    if (this.state.hasError) {
      return <AppErrorFallback onReload={this.props.onReload} />;
    }
    return this.props.children;
  }
}

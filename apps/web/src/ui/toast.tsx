import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { FocusEvent, ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FEEDBACK_LABELS } from '../constants/labels';
import { IconAlert, IconCheck, IconClose, IconInfo, IconSpinner } from './icons';
import { subscribeModalDialogs, topModalDialog, topModalIsSheet } from './modal-stack';
import { ProgressBar } from './progress-bar';
import { createToastStore } from './toast-store';
import type { ToastItem, ToastOptions, ToastStore, ToastTone } from './toast-store';
import styles from './toast.module.css';

export type { ToastAction, ToastOptions, ToastTone } from './toast-store';

export interface ToastContextValue {
  show: (toast: ToastOptions) => void;
  dismiss: (key: string) => void;
}

export interface ToastProviderProps {
  children: ReactNode;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_ICONS: Record<ToastTone, (props: { size: number }) => ReactElement> = {
  success: IconCheck,
  error: IconAlert,
  info: IconInfo,
  progress: IconSpinner,
};

/**
 * One toast, or (without `item`) the empty slot the next toast fills. The live region is mounted
 * before it has text, which is what makes screen readers announce it.
 */
function ToastCard({ item, store }: { item?: ToastItem; store: ToastStore }): ReactElement {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (item === undefined) return;
    // A focused control that an update removed does not always report its blur.
    if (!cardRef.current?.contains(document.activeElement)) {
      store.setPaused(item.id, 'focused', false);
    }
    // When the area scrolls, what was just shown must be visible.
    if (item.tone !== 'progress') {
      cardRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [item, store]);

  function handleBlur(event: FocusEvent<HTMLDivElement>): void {
    if (item && !event.currentTarget.contains(event.relatedTarget)) {
      store.setPaused(item.id, 'focused', false);
    }
  }

  const isProgress = item?.tone === 'progress';
  const liveProps =
    item?.tone === 'error'
      ? { role: 'alert' }
      : { role: item ? 'status' : undefined, 'aria-live': 'polite' as const };
  const Icon = item ? TONE_ICONS[item.tone] : null;
  const text = item ? (
    <div className={styles.text}>
      <p className={styles.message}>{item.message}</p>
      {item.description !== undefined && <p className={styles.description}>{item.description}</p>}
    </div>
  ) : null;
  const action = item?.action ? (
    <button type="button" className={styles.action} onClick={() => store.runAction(item.id)}>
      {item.action.label}
    </button>
  ) : null;

  return (
    <div
      ref={cardRef}
      className={item ? styles.toast : styles.slot}
      data-tone={item?.tone}
      onMouseEnter={() => item && store.setPaused(item.id, 'hovered', true)}
      onMouseLeave={() => item && store.setPaused(item.id, 'hovered', false)}
      onFocus={() => item && store.setPaused(item.id, 'focused', true)}
      onBlur={handleBlur}
    >
      {Icon ? (
        <span className={styles.icon} aria-hidden="true">
          <Icon size={18} />
        </span>
      ) : null}
      <div className={styles.body}>
        <div
          {...liveProps}
          aria-atomic="true"
          className={isProgress ? 'visually-hidden' : styles.content}
        >
          {isProgress ? (
            item.announcement
          ) : (
            <>
              {text}
              {action}
            </>
          )}
        </div>
        {isProgress ? (
          <>
            {text}
            {item.progress !== undefined && (
              <div className={styles.bar}>
                <ProgressBar value={item.progress} label={item.message} />
              </div>
            )}
            {action}
          </>
        ) : null}
      </div>
      {item ? (
        <button
          type="button"
          className={styles.close}
          aria-label={FEEDBACK_LABELS.closeToast}
          onClick={() => store.close(item.id)}
        >
          <IconClose size={18} />
        </button>
      ) : null}
    </div>
  );
}

/**
 * The toast area. It is rendered into one node that moves between the page and the topmost modal
 * dialog, so nothing remounts: toasts, timers and `onClose` survive the move.
 */
function ToastViewport({ store }: { store: ToastStore }): ReactElement {
  const { items, nextId } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const overSheet = useSyncExternalStore(subscribeModalDialogs, topModalIsSheet, topModalIsSheet);
  const homeRef = useRef<HTMLDivElement>(null);
  const [host] = useState(() => {
    const element = document.createElement('div');
    element.style.display = 'contents';
    return element;
  });

  useLayoutEffect(() => {
    function place(): void {
      const target = topModalDialog() ?? homeRef.current;
      if (target === null || host.parentElement === target) return;
      target.appendChild(host);
      // The pointer and the focus do not follow a moved node.
      store.releasePauses();
    }

    place();
    const unsubscribe = subscribeModalDialogs(place);
    return () => {
      unsubscribe();
      host.remove();
    };
  }, [host, store]);

  return (
    <>
      <div ref={homeRef} style={{ display: 'contents' }} />
      {createPortal(
        <section
          className={styles.viewport}
          role="region"
          aria-label="Notificações"
          data-over-sheet={overSheet || undefined}
        >
          {[...items, undefined].map((item) => (
            <ToastCard key={item?.id ?? nextId} item={item} store={store} />
          ))}
        </section>,
        host,
      )}
    </>
  );
}

export function ToastProvider({ children }: ToastProviderProps): ReactElement {
  const [store] = useState(createToastStore);

  useEffect(() => store.start(), [store]);

  const value = useMemo<ToastContextValue>(
    () => ({ show: store.show, dismiss: store.dismiss }),
    [store],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastViewport store={store} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (context === null) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}

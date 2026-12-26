import { useEffect, useRef } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { PWA_LABELS } from '../constants/labels';
import { useToast } from '../ui';

function logRegisterError(error: unknown): void {
  console.error('Service worker registration failed', error);
}

/**
 * Registers the service worker and offers the new version through a persistent toast. It never
 * reloads by itself, so reading is never interrupted; "offline ready" is deliberately ignored.
 */
export function PwaUpdatePrompt(): null {
  const toast = useToast();
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({ onRegisterError: logRegisterError });
  const announcedRef = useRef(false);

  useEffect(() => {
    if (!needRefresh) {
      announcedRef.current = false;
      return;
    }
    if (announcedRef.current) return;
    announcedRef.current = true;
    toast.show({
      key: 'app-update',
      tone: 'info',
      message: PWA_LABELS.updateAvailable,
      durationMs: 0,
      action: {
        label: PWA_LABELS.update,
        onClick: () => void updateServiceWorker(true),
      },
    });
  }, [needRefresh, toast, updateServiceWorker]);

  return null;
}

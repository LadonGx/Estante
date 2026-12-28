/** The line to an import worker, shared by the queue and by "Importar de novo". */
import type { ImportWorkerRequest, ImportWorkerResponse } from './messages';

export interface CallbackWorkerPort {
  postMessage(message: ImportWorkerRequest): void;
  onMessage(listener: (message: ImportWorkerResponse) => void): () => void;
  onError?: (listener: () => void) => () => void;
}

/**
 * A port with its own import worker, spawned on the first message. The queue has one (through
 * `getImportQueue()`); each re-import creates another and calls `terminate()` when it ends.
 */
export function createLazyBrowserWorkerPort(): CallbackWorkerPort & { terminate(): void } {
  let worker: Worker | null = null;
  const listeners = new Set<(message: ImportWorkerResponse) => void>();
  const errorListeners = new Set<() => void>();

  function ensureWorker(): Worker {
    if (!worker) {
      const created = new Worker(new URL('./import.worker.ts', import.meta.url), {
        type: 'module',
      });
      created.addEventListener('message', (event: MessageEvent<ImportWorkerResponse>) => {
        for (const listener of [...listeners]) {
          listener(event.data);
        }
      });
      created.addEventListener('error', () => {
        // A crashed worker is dead: drop it so the next postMessage spawns a fresh one.
        created.terminate();
        if (worker === created) {
          worker = null;
        }
        for (const listener of [...errorListeners]) {
          listener();
        }
      });
      worker = created;
    }
    return worker;
  }

  return {
    terminate(): void {
      worker?.terminate();
      worker = null;
    },
    postMessage(message: ImportWorkerRequest): void {
      ensureWorker().postMessage(message);
    },
    onMessage(listener: (message: ImportWorkerResponse) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onError(listener: () => void): () => void {
      errorListeners.add(listener);
      return () => {
        errorListeners.delete(listener);
      };
    },
  };
}

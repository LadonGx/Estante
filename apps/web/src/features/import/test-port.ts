import type { CallbackWorkerPort } from './import-queue';
import type { ImportWorkerRequest, ImportWorkerResponse } from './messages';
import { createImportWorkerHandler, type ImportWorkerHandlerDeps } from './worker-handler';

// jsdom omits `Blob.prototype.stream()`, which real browsers/Web Workers provide and the
// in-process worker handler uses for streaming SHA-256 hashing.
if (typeof Blob !== 'undefined' && typeof Blob.prototype.stream !== 'function') {
  Object.defineProperty(Blob.prototype, 'stream', {
    configurable: true,
    writable: true,
    value: function stream(this: Blob): ReadableStream<Uint8Array> {
      return new ReadableStream<Uint8Array>({
        start: (controller) => {
          this.arrayBuffer()
            .then((buffer) => {
              if (buffer.byteLength > 0) {
                controller.enqueue(new Uint8Array(buffer));
              }
              controller.close();
            })
            .catch((error: unknown) => {
              controller.error(error);
            });
        },
      });
    },
  });
}

export interface ManualWorkerPort {
  readonly port: CallbackWorkerPort;
  readonly requests: ImportWorkerRequest[];
  emit(response: ImportWorkerResponse): void;
  emitFatalError(): void;
}

/** Controllable fake worker port for deterministic state-transition and UI tests. */
export function createManualWorkerPort(): ManualWorkerPort {
  const requests: ImportWorkerRequest[] = [];
  const listeners = new Set<(message: ImportWorkerResponse) => void>();
  const errorListeners = new Set<() => void>();

  const port: CallbackWorkerPort = {
    postMessage(message: ImportWorkerRequest): void {
      requests.push(message);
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

  return {
    port,
    requests,
    emit(response: ImportWorkerResponse): void {
      for (const listener of [...listeners]) {
        listener(response);
      }
    },
    emitFatalError(): void {
      for (const listener of [...errorListeners]) {
        listener();
      }
    },
  };
}

/**
 * Wires `createImportWorkerHandler` in-process behind an `ImportWorkerPort`,
 * exercising magic-byte detection, streaming SHA-256, CBR→CBZ conversion, CBZ parsing and FileStore writes.
 */
export function createInProcessWorkerPort(
  deps: Omit<ImportWorkerHandlerDeps, 'post'>,
): CallbackWorkerPort {
  const listeners = new Set<(message: ImportWorkerResponse) => void>();
  const handle = createImportWorkerHandler({
    ...deps,
    post(message: ImportWorkerResponse): void {
      for (const listener of [...listeners]) {
        listener(message);
      }
    },
  });

  return {
    postMessage(message: ImportWorkerRequest): void {
      queueMicrotask(() => {
        void handle(message);
      });
    },
    onMessage(listener: (message: ImportWorkerResponse) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

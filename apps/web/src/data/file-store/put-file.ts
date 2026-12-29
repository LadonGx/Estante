/** One write to the `FileStore` from the main thread: OPFS only writes inside a worker. */

const PUT_FILE_TIMEOUT_MS = 30_000;

export interface PutFileRequest {
  key: string;
  data: Blob;
}

export type PutFileResponse = { ok: true } | { ok: false; name: string; message: string };

/**
 * Writes `data` under `key` in a worker of its own, terminated after the write, after any failure
 * and after 30 s without an answer. Rejects with the name of the worker's error
 * (`QuotaExceededError`), and may leave a partial blob behind: the caller deletes the key.
 */
export function putFileInWorker(key: string, data: Blob): Promise<void> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./put-file.worker.ts', import.meta.url), { type: 'module' });
    let settled = false;

    function finish(error?: unknown): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      if (error === undefined) resolve();
      else reject(error);
    }

    const timer = setTimeout(
      () => finish(new Error('The file writer gave no answer')),
      PUT_FILE_TIMEOUT_MS,
    );

    worker.onmessage = (event: MessageEvent<PutFileResponse>) => {
      const response = event.data;
      if (response.ok) {
        finish();
        return;
      }
      const error = new Error(response.message);
      error.name = response.name;
      finish(error);
    };
    worker.onerror = () => finish(new Error('The file writer stopped'));
    worker.onmessageerror = () => finish(new Error('The file writer sent an unreadable answer'));

    try {
      const request: PutFileRequest = { key, data };
      worker.postMessage(request);
    } catch (error: unknown) {
      finish(error);
    }
  });
}

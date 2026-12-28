import { OpfsFileStore } from './opfs-file-store';
import type { PutFileRequest, PutFileResponse } from './put-file';

// The web tsconfig has only the DOM lib, so the dedicated-worker scope is typed locally.
interface PutFileWorkerScope {
  onmessage: ((event: MessageEvent<PutFileRequest>) => void) | null;
  postMessage(message: PutFileResponse): void;
}

const scope = self as unknown as PutFileWorkerScope;

/** A `DOMException` does not keep its name across `postMessage` in every browser. */
function failure(error: unknown): PutFileResponse {
  const { name, message } = (error ?? {}) as { name?: unknown; message?: unknown };
  return {
    ok: false,
    name: typeof name === 'string' ? name : 'Error',
    message: typeof message === 'string' ? message : String(error),
  };
}

scope.onmessage = (event) => {
  const { key, data } = event.data;
  void new OpfsFileStore().put(key, data).then(
    () => scope.postMessage({ ok: true }),
    (error: unknown) => scope.postMessage(failure(error)),
  );
};

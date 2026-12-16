import { OpfsFileStore } from '../../data/file-store/opfs-file-store';
import type { ImportWorkerRequest, ImportWorkerResponse } from './messages';
import { createImportWorkerHandler } from './worker-handler';

// The web tsconfig has only the DOM lib, so the dedicated-worker scope is typed locally.
interface ImportWorkerScope {
  onmessage: ((event: MessageEvent<ImportWorkerRequest>) => void) | null;
  postMessage(message: ImportWorkerResponse): void;
}

const scope = self as unknown as ImportWorkerScope;

// Writes must happen here: OPFS `createSyncAccessHandle` only exists in workers.
const handle = createImportWorkerHandler({
  fileStore: new OpfsFileStore(),
  post: (message) => scope.postMessage(message),
});

scope.onmessage = (event) => {
  void handle(event.data);
};

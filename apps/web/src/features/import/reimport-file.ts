/**
 * "Importar de novo" (spec 12): stores a file the device lost again, from the same source bytes, in
 * its own instance of the import worker. The queue and its worker are never touched.
 */
import { newId, type WorkFile } from '@estante/shared';
import { coverKey, fileKey, getFileStore, type FileStore } from '../../data/file-store';
import { workFileRepo } from '../../data/repos';
import { isQuotaError } from '../reader/quota-error';
import { createLazyBrowserWorkerPort, type CallbackWorkerPort } from './import-queue';
import type {
  ImportWorkerRequest,
  ImportWorkerResponse,
  InspectedMessage,
  StoredMessage,
} from './messages';

export type ReimportStep =
  { phase: 'reading'; percent: number } | { phase: 'converting' } | { phase: 'saving' };

export type ReimportFailure = 'different' | 'quota' | 'failed';

export type ReimportOutcome =
  | { status: 'done'; sha256: string; sizeBytes: number }
  | { status: 'error'; reason: ReimportFailure }
  /** The file or its work was deleted while this ran: nothing is left behind. */
  | { status: 'gone' };

export interface ReimportDeps {
  createPort?: () => CallbackWorkerPort & { terminate(): void };
  fileStore?: FileStore;
  /** The EPUB or PDF cover, made on the main thread. */
  readCover?: (file: File, format: 'epub' | 'pdf') => Promise<Blob | null>;
}

async function defaultReadCover(file: File, format: 'epub' | 'pdf'): Promise<Blob | null> {
  if (format === 'epub') {
    const { readEpub } = await import('./epub');
    return (await readEpub(file)).cover;
  }
  const { readPdf } = await import('./pdf');
  return (await readPdf(file)).cover;
}

class WorkerFailure extends Error {
  constructor(readonly reason: ReimportFailure) {
    super(reason);
  }
}

/** One request at a time over one port: resolves with the answer of the matching type. */
function createClient(port: CallbackWorkerPort, onStep: (step: ReimportStep) => void) {
  let pending: {
    type: 'inspected' | 'stored';
    resolve(message: ImportWorkerResponse): void;
    reject(error: Error): void;
  } | null = null;

  port.onMessage((message) => {
    if (message.type === 'progress') {
      if (message.state === 'reading') onStep({ phase: 'reading', percent: message.percent ?? 0 });
      else if (message.state === 'converting') onStep({ phase: 'converting' });
      else onStep({ phase: 'saving' });
      return;
    }
    if (!pending) return;
    if (message.type === 'error') {
      // An unsupported file cannot be the one that was imported.
      const reason =
        message.reason === 'quota'
          ? 'quota'
          : message.reason === 'unsupported'
            ? 'different'
            : 'failed';
      pending.reject(new WorkerFailure(reason));
    } else if (message.type === pending.type) {
      pending.resolve(message);
    }
  });
  port.onError?.(() => pending?.reject(new WorkerFailure('failed')));

  return function request<T extends InspectedMessage | StoredMessage>(
    message: ImportWorkerRequest,
    type: T['type'],
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      pending = {
        type,
        resolve: (answer) => resolve(answer as T),
        reject,
      };
      port.postMessage(message);
    });
  };
}

async function isGone(workFileId: string): Promise<boolean> {
  return (await workFileRepo.get(workFileId)) === undefined;
}

/** Best effort: the record is already gone, only the bytes this run may have written are left. */
async function deleteBlobs(fileStore: FileStore, file: WorkFile): Promise<void> {
  for (const key of [fileKey(file.id, file.format), coverKey(file.id)]) {
    await fileStore.delete(key).catch(() => undefined);
  }
}

/** The cover to hand to the worker: only when the stored one is missing, and never a failure. */
async function missingCover(
  file: WorkFile,
  picked: File,
  fileStore: FileStore,
  readCover: NonNullable<ReimportDeps['readCover']>,
): Promise<Blob | null> {
  if (file.coverKey === null || file.format === 'cbz') return null;
  try {
    // An empty cover is what an interrupted write leaves behind.
    if ((await fileStore.get(file.coverKey)).size > 0) return null;
  } catch {
    // Missing: made again below.
  }
  try {
    return await readCover(picked, file.format);
  } catch (error) {
    console.warn('Could not make the cover again', error);
    return null;
  }
}

/** Runs one re-import to its end. Never rejects; a different source file writes nothing. */
export async function reimportFile(
  file: WorkFile,
  picked: File,
  onStep: (step: ReimportStep) => void,
  deps: ReimportDeps = {},
): Promise<ReimportOutcome> {
  const {
    createPort = createLazyBrowserWorkerPort,
    fileStore = getFileStore(),
    readCover = defaultReadCover,
  } = deps;

  let port: (CallbackWorkerPort & { terminate(): void }) | null = null;
  let storing = false;
  try {
    port = createPort();
    const request = createClient(port, onStep);
    const fileId = newId();

    const inspected = await request<InspectedMessage>(
      { type: 'inspect', fileId, file: picked },
      'inspected',
    );
    if (inspected.sourceSha256 !== file.sourceSha256) {
      return { status: 'error', reason: 'different' };
    }

    onStep({ phase: inspected.format === 'cbr' ? 'converting' : 'saving' });
    const cover = await missingCover(file, picked, fileStore, readCover);
    if (await isGone(file.id)) return { status: 'gone' };

    storing = true;
    const stored = await request<StoredMessage>(
      {
        type: 'store',
        fileId,
        workFileId: file.id,
        file: picked,
        format: inspected.format,
        cover,
      },
      'stored',
    );

    // A record without a cover cannot point to the one just made.
    if (file.coverKey === null && stored.coverKey !== null) {
      await fileStore.delete(stored.coverKey).catch(() => undefined);
    }
    // Throws when the file was deleted meanwhile.
    await workFileRepo.update(file.id, { sha256: stored.sha256, sizeBytes: stored.sizeBytes });
    return { status: 'done', sha256: stored.sha256, sizeBytes: stored.sizeBytes };
  } catch (error) {
    if (storing && (await isGone(file.id).catch(() => false))) {
      await deleteBlobs(fileStore, file);
      return { status: 'gone' };
    }
    console.error('Could not import the file again', error);
    if (error instanceof WorkerFailure) return { status: 'error', reason: error.reason };
    return { status: 'error', reason: isQuotaError(error) ? 'quota' : 'failed' };
  } finally {
    port?.terminate();
  }
}

// ---------------------------------------------------------------------------------------------
// The running jobs: they belong to the file, not to the screen that started them.
// ---------------------------------------------------------------------------------------------

export interface ReimportState {
  running: boolean;
  /** What the running job is doing. */
  step: ReimportStep | null;
  failure: ReimportFailure | null;
  /** Grows with each finished re-import: the reader remounts. */
  version: number;
  /** What the last finished one wrote to the record. */
  written: { sha256: string; sizeBytes: number } | null;
}

const IDLE: ReimportState = {
  running: false,
  step: null,
  failure: null,
  version: 0,
  written: null,
};

const states = new Map<string, ReimportState>();
const jobs = new Map<string, Promise<ReimportOutcome>>();
const listeners = new Set<() => void>();
let testDeps: ReimportDeps = {};

function setState(fileId: string, patch: Partial<ReimportState>): void {
  states.set(fileId, { ...getReimportState(fileId), ...patch });
  for (const listener of [...listeners]) listener();
}

export function getReimportState(fileId: string): ReimportState {
  return states.get(fileId) ?? IDLE;
}

export function subscribeReimport(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Starts a re-import, or returns the one already running for this file. */
export function startReimport(file: WorkFile, picked: File): Promise<ReimportOutcome> {
  const running = jobs.get(file.id);
  if (running) return running;

  setState(file.id, { running: true, step: { phase: 'reading', percent: 0 }, failure: null });
  const job = reimportFile(file, picked, (step) => setState(file.id, { step }), testDeps).then(
    (outcome) => {
      jobs.delete(file.id);
      setState(file.id, {
        running: false,
        step: null,
        failure: outcome.status === 'error' ? outcome.reason : null,
        ...(outcome.status === 'done'
          ? {
              version: getReimportState(file.id).version + 1,
              written: { sha256: outcome.sha256, sizeBytes: outcome.sizeBytes },
            }
          : {}),
      });
      return outcome;
    },
  );
  jobs.set(file.id, job);
  return job;
}

/** Test helper: replaces the worker and cover reader, or restores them with no argument. */
export function setReimportDepsForTests(deps: ReimportDeps = {}): void {
  testDeps = deps;
}

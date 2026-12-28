/**
 * "Importar de novo" (spec 12): stores a file the device lost again, from the same source bytes, in
 * its own instance of the import worker. The queue and its worker are never touched.
 */
import { newId, type WorkFile } from '@estante/shared';
import { coverKey, fileKey, getFileStore, type FileStore } from '../../data/file-store';
import { workFileRepo } from '../../data/repos';
import { isQuotaError } from '../reader/quota-error';
import type {
  ImportErrorReason,
  ImportWorkerRequest,
  ImportWorkerResponse,
  InspectedMessage,
  StoredMessage,
} from './messages';
import { createLazyBrowserWorkerPort, type CallbackWorkerPort } from './worker-port';

export type ReimportStep =
  { phase: 'reading'; percent: number } | { phase: 'converting' } | { phase: 'saving' };

export type ReimportFailure = 'different' | 'quota' | 'failed';

export type ReimportOutcome =
  | { status: 'done'; sha256: string; sizeBytes: number }
  | {
      status: 'error';
      reason: ReimportFailure;
      /** Why the worker could not read the source, when it said. */
      cause?: Extract<ImportErrorReason, 'corrupt' | 'encrypted'>;
      /** The bytes are stored: only this change to the record is missing. */
      unsaved?: { sha256: string; sizeBytes: number };
    }
  /** The file or its work was deleted while this ran: nothing is left behind. */
  | { status: 'gone' };

export interface ReimportDeps {
  createPort?: () => CallbackWorkerPort & { terminate(): void };
  fileStore?: FileStore;
  /** The EPUB or PDF cover, made on the main thread. */
  readCover?: (file: File, format: 'epub' | 'pdf') => Promise<Blob | null>;
  /** The answer of an `inspect` already made over the same port, so the file is not hashed twice. */
  inspected?: InspectedMessage;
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
  constructor(
    readonly reason: ReimportFailure,
    readonly detail?: Extract<ImportErrorReason, 'corrupt' | 'encrypted'>,
  ) {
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
      const detail =
        message.reason === 'corrupt' || message.reason === 'encrypted' ? message.reason : undefined;
      pending.reject(new WorkerFailure(reason, detail));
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

/**
 * The last step of a re-import, once the bytes are stored. A failure here keeps the bytes: they are
 * the person's book. Only a record deleted meanwhile takes them along.
 */
export async function saveRestoredRecord(
  file: WorkFile,
  written: { sha256: string; sizeBytes: number },
  fileStore: FileStore,
): Promise<ReimportOutcome> {
  const { sha256, sizeBytes } = written;
  try {
    // Throws when the file was deleted meanwhile.
    await workFileRepo.update(file.id, { sha256, sizeBytes });
    return { status: 'done', sha256, sizeBytes };
  } catch (error) {
    if (await isGone(file.id).catch(() => false)) {
      await deleteBlobs(fileStore, file);
      return { status: 'gone' };
    }
    console.error('Could not import the file again', error);
    return {
      status: 'error',
      reason: isQuotaError(error) ? 'quota' : 'failed',
      unsaved: { sha256, sizeBytes },
    };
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
    const fileId = deps.inspected?.fileId ?? newId();

    const inspected =
      deps.inspected ??
      (await request<InspectedMessage>({ type: 'inspect', fileId, file: picked }, 'inspected'));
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
    return await saveRestoredRecord(file, stored, fileStore);
  } catch (error) {
    if (storing && (await isGone(file.id).catch(() => false))) {
      await deleteBlobs(fileStore, file);
      return { status: 'gone' };
    }
    console.error('Could not import the file again', error);
    if (error instanceof WorkerFailure) {
      return {
        status: 'error',
        reason: error.reason,
        ...(error.detail !== undefined ? { cause: error.detail } : {}),
      };
    }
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

/** The job running for this file, started here or by the import queue. */
export function getReimportJob(fileId: string): Promise<ReimportOutcome> | undefined {
  return jobs.get(fileId);
}

/**
 * Runs `run` as the job of this file, or returns the one already running: two writers over the same
 * key would let the rollback of one delete the bytes of the other. `run` must not reject.
 */
export function runAsReimportJob(
  fileId: string,
  run: (onStep: (step: ReimportStep) => void) => Promise<ReimportOutcome>,
): Promise<ReimportOutcome> {
  const running = jobs.get(fileId);
  if (running) return running;

  setState(fileId, { running: true, step: { phase: 'reading', percent: 0 }, failure: null });
  const job = run((step) => setState(fileId, { step })).then((outcome) => {
    jobs.delete(fileId);
    setState(fileId, {
      running: false,
      step: null,
      failure: outcome.status === 'error' ? outcome.reason : null,
      ...(outcome.status === 'done'
        ? {
            version: getReimportState(fileId).version + 1,
            written: { sha256: outcome.sha256, sizeBytes: outcome.sizeBytes },
          }
        : {}),
    });
    return outcome;
  });
  jobs.set(fileId, job);
  return job;
}

/** Starts a re-import, or returns the one already running for this file. */
export function startReimport(file: WorkFile, picked: File): Promise<ReimportOutcome> {
  return runAsReimportJob(file.id, (onStep) => reimportFile(file, picked, onStep, testDeps));
}

/** Test helper: replaces the worker and cover reader, or restores them with no argument. */
export function setReimportDepsForTests(deps: ReimportDeps = {}): void {
  testDeps = deps;
}

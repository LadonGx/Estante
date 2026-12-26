import {
  computeSortIndex,
  defaultWorkFields,
  formatFileLabel,
  newId,
  toSortTitle,
  type FileFormat,
} from '@estante/shared';
import { getFileStore, type FileStore } from '../../data/file-store';
import { workFileRepo, workRepo } from '../../data/repos';
import type { WorkPatch } from '../../data/repos/work-repo';
import { ensurePersistentStorage as defaultEnsurePersistentStorage } from '../../data/storage';
import {
  fileTitle,
  fillMissingWorkFields,
  normalizeSeriesKey,
  resolveKind,
  workCoverKey,
  type BatchComicKind,
  type WorkFillableFields,
} from './grouping';
import {
  IMPORT_ERROR_MESSAGES,
  type ErrorMessage,
  type ImportState,
  type ImportWorkerRequest,
  type ImportWorkerResponse,
  type InspectedMessage,
  type StoredMessage,
} from './messages';
import { ImportAdapterError, type BookMetadata } from './types';

export type { BatchComicKind } from './grouping';

export interface ImportQueueItem {
  readonly id: string;
  readonly fileName: string;
  readonly state: ImportState;
  readonly percent?: number;
  readonly message?: string;
}

export interface CallbackWorkerPort {
  postMessage(message: ImportWorkerRequest): void;
  onMessage(listener: (message: ImportWorkerResponse) => void): () => void;
  onError?: (listener: () => void) => () => void;
}

export type ImportWorkerPort = CallbackWorkerPort;

export interface ImportQueueDeps {
  port: ImportWorkerPort;
  fileStore?: FileStore;
  readEpub?: (file: File) => Promise<BookMetadata>;
  readPdf?: (file: File) => Promise<BookMetadata>;
  ensurePersistentStorage?: () => Promise<boolean>;
}

export interface ImportQueue {
  add(files: readonly File[], batchKind: BatchComicKind): void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): readonly ImportQueueItem[];
}

interface QueuedTask {
  readonly id: string;
  readonly file: File;
  readonly batchKind: BatchComicKind;
}

type InspectOutcome = InspectedMessage | ErrorMessage;
type StoreOutcome = StoredMessage | ErrorMessage;

type PendingWorkerStep =
  | {
      kind: 'inspect';
      fileId: string;
      resolve: (outcome: InspectOutcome) => void;
    }
  | {
      kind: 'store';
      fileId: string;
      resolve: (outcome: StoreOutcome) => void;
    };

function cleanNullableString(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanStringArray(values: readonly string[]): string[] {
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      result.push(trimmed);
    }
  }
  return result;
}

function normalizeFiniteNumber(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeYear(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return null;
  }
  return value >= 0 && value <= 9999 ? value : null;
}

function normalizePageCount(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return null;
  }
  return value;
}

async function defaultReadEpub(file: File): Promise<BookMetadata> {
  const { readEpub } = await import('./epub');
  return readEpub(file);
}

async function defaultReadPdf(file: File): Promise<BookMetadata> {
  const { readPdf } = await import('./pdf');
  return readPdf(file);
}

function attachPortListeners(
  port: ImportWorkerPort,
  onResponse: (message: ImportWorkerResponse) => void,
  onFatalError: () => void,
): void {
  port.onMessage(onResponse);
  port.onError?.(onFatalError);
}

export function createImportQueue(deps: ImportQueueDeps): ImportQueue {
  const {
    port,
    fileStore = getFileStore(),
    readEpub = defaultReadEpub,
    readPdf = defaultReadPdf,
    ensurePersistentStorage = defaultEnsurePersistentStorage,
  } = deps;

  let snapshot: readonly ImportQueueItem[] = [];
  const listeners = new Set<() => void>();
  const pendingTasks: QueuedTask[] = [];
  let running = false;
  let persistentRequested = false;
  let pendingStep: PendingWorkerStep | null = null;

  function notify(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function updateItem(
    id: string,
    patch: { state: ImportState; percent?: number; message?: string },
  ): void {
    let changed = false;
    const next = snapshot.map((item): ImportQueueItem => {
      if (item.id !== id) {
        return item;
      }
      changed = true;
      return {
        id: item.id,
        fileName: item.fileName,
        state: patch.state,
        ...(patch.percent !== undefined ? { percent: patch.percent } : {}),
        ...(patch.message !== undefined ? { message: patch.message } : {}),
      };
    });
    if (changed) {
      snapshot = next;
      notify();
    }
  }

  function failWithQuota(failedFileId: string): void {
    pendingTasks.length = 0;
    snapshot = snapshot.map((item): ImportQueueItem => {
      if (item.id === failedFileId) {
        return {
          id: item.id,
          fileName: item.fileName,
          state: 'error',
          message: IMPORT_ERROR_MESSAGES.quota,
        };
      }
      if (item.state === 'queued') {
        return {
          id: item.id,
          fileName: item.fileName,
          state: 'cancelled',
        };
      }
      return item;
    });
    notify();
  }

  attachPortListeners(
    port,
    (message) => {
      if (!pendingStep || message.fileId !== pendingStep.fileId) {
        return;
      }

      if (message.type === 'progress') {
        updateItem(pendingStep.fileId, {
          state: message.state,
          percent: message.percent,
        });
        return;
      }

      if (message.type === 'error') {
        const step = pendingStep;
        pendingStep = null;
        step.resolve(message);
        return;
      }

      if (message.type === 'inspected' && pendingStep.kind === 'inspect') {
        const step = pendingStep;
        pendingStep = null;
        step.resolve(message);
        return;
      }

      if (message.type === 'stored' && pendingStep.kind === 'store') {
        const step = pendingStep;
        pendingStep = null;
        step.resolve(message);
      }
    },
    () => {
      if (!pendingStep) {
        return;
      }
      const step = pendingStep;
      pendingStep = null;
      step.resolve({
        type: 'error',
        fileId: step.fileId,
        reason: 'unknown',
        message: IMPORT_ERROR_MESSAGES.unknown,
      });
    },
  );

  function requestInspect(fileId: string, file: File): Promise<InspectOutcome> {
    return new Promise<InspectOutcome>((resolve) => {
      pendingStep = { kind: 'inspect', fileId, resolve };
      try {
        port.postMessage({ type: 'inspect', fileId, file });
      } catch {
        if (pendingStep?.fileId === fileId) {
          pendingStep = null;
        }
        resolve({
          type: 'error',
          fileId,
          reason: 'unknown',
          message: IMPORT_ERROR_MESSAGES.unknown,
        });
      }
    });
  }

  function requestStore(
    request: Extract<ImportWorkerRequest, { type: 'store' }>,
  ): Promise<StoreOutcome> {
    return new Promise<StoreOutcome>((resolve) => {
      pendingStep = { kind: 'store', fileId: request.fileId, resolve };
      try {
        port.postMessage(request);
      } catch {
        if (pendingStep?.fileId === request.fileId) {
          pendingStep = null;
        }
        resolve({
          type: 'error',
          fileId: request.fileId,
          reason: 'unknown',
          message: IMPORT_ERROR_MESSAGES.unknown,
        });
      }
    });
  }

  function handleWorkerError(fileId: string, error: ErrorMessage): void {
    if (error.reason === 'quota') {
      failWithQuota(fileId);
      return;
    }
    const message =
      error.message.trim().length > 0 ? error.message : IMPORT_ERROR_MESSAGES[error.reason];
    updateItem(fileId, { state: 'error', message });
  }

  async function persistImportedFile(
    task: QueuedTask,
    inspected: InspectedMessage,
    bookMeta: BookMetadata | null,
    workFileId: string,
    stored: StoredMessage,
  ): Promise<void> {
    const isBookOrPdf = inspected.format === 'epub' || inspected.format === 'pdf';
    const storedFormat: FileFormat = inspected.format === 'cbr' ? 'cbz' : inspected.format;

    const rawSeries = isBookOrPdf ? (bookMeta?.series ?? null) : (stored.comicInfo?.series ?? null);
    const rawTitle = isBookOrPdf ? (bookMeta?.title ?? null) : (stored.comicInfo?.title ?? null);
    const metadataTitle = cleanNullableString(rawTitle);

    const seriesKey = normalizeSeriesKey(rawSeries);
    const seriesDisplayTitle = rawSeries !== null ? rawSeries.trim().replace(/\s+/g, ' ') : '';

    const number =
      inspected.format === 'cbz' || inspected.format === 'cbr'
        ? normalizeFiniteNumber(stored.comicInfo?.number)
        : null;

    const volume =
      inspected.format === 'cbz' || inspected.format === 'cbr'
        ? normalizeFiniteNumber(stored.comicInfo?.volume)
        : inspected.format === 'epub'
          ? normalizeFiniteNumber(bookMeta?.seriesIndex)
          : null;

    const incomingFillable: WorkFillableFields = {
      authors: cleanStringArray(
        isBookOrPdf ? (bookMeta?.authors ?? []) : (stored.comicInfo?.writers ?? []),
      ),
      description: cleanNullableString(
        isBookOrPdf ? (bookMeta?.description ?? null) : (stored.comicInfo?.summary ?? null),
      ),
      genres: cleanStringArray(isBookOrPdf ? [] : (stored.comicInfo?.genres ?? [])),
      year: isBookOrPdf ? null : normalizeYear(stored.comicInfo?.year),
    };

    const pageCount =
      inspected.format === 'pdf'
        ? normalizePageCount(bookMeta?.pageCount ?? stored.pageCount)
        : inspected.format === 'epub'
          ? null
          : normalizePageCount(stored.pageCount);

    const fallbackLabel = fileTitle(metadataTitle, task.file.name);
    const label = formatFileLabel({ volume, number, fallback: fallbackLabel });
    const pickedFileName = task.file.name.trim().length > 0 ? task.file.name : fallbackLabel;
    const importedAt = new Date().toISOString();

    await workRepo.inWorkTransaction(async () => {
      const existingWorks = seriesKey !== null ? await workRepo.listBySeriesKey(seriesKey) : [];
      const existingWork = existingWorks[0];

      if (!existingWork) {
        const title =
          seriesKey !== null && seriesDisplayTitle.length > 0
            ? seriesDisplayTitle
            : fileTitle(metadataTitle, task.file.name);

        const kind = resolveKind({
          format: inspected.format,
          comicInfoKind: stored.comicInfo?.kind ?? null,
          batchKind: task.batchKind,
        });

        const createdWork = await workRepo.create({
          title,
          sortTitle: toSortTitle(title),
          seriesKey,
          kind,
          authors: incomingFillable.authors,
          description: incomingFillable.description,
          genres: incomingFillable.genres,
          year: incomingFillable.year,
          coverKey: stored.coverKey,
          lastReadAt: null,
          hiddenFromHistoryAt: null,
          source: { type: 'local' },
          ...defaultWorkFields(),
        });

        const sortIndex = computeSortIndex({ number, volume, existingSortIndexes: [] });

        await workFileRepo.create(
          {
            workId: createdWork.id,
            fileName: pickedFileName,
            format: storedFormat,
            originalFormat: inspected.format,
            sizeBytes: stored.sizeBytes,
            sourceSha256: inspected.sourceSha256,
            sha256: stored.sha256,
            storageKey: stored.storageKey,
            coverKey: stored.coverKey,
            label,
            title: metadataTitle,
            number,
            volume,
            sortIndex,
            pageCount,
            importedAt,
          },
          { id: workFileId },
        );
        return;
      }

      const existingFiles = await workFileRepo.listByWork(existingWork.id);
      const sortIndex = computeSortIndex({
        number,
        volume,
        existingSortIndexes: existingFiles.map((file) => file.sortIndex),
      });

      const createdFile = await workFileRepo.create(
        {
          workId: existingWork.id,
          fileName: pickedFileName,
          format: storedFormat,
          originalFormat: inspected.format,
          sizeBytes: stored.sizeBytes,
          sourceSha256: inspected.sourceSha256,
          sha256: stored.sha256,
          storageKey: stored.storageKey,
          coverKey: stored.coverKey,
          label,
          title: metadataTitle,
          number,
          volume,
          sortIndex,
          pageCount,
          importedAt,
        },
        { id: workFileId },
      );

      const nextCoverKey = workCoverKey([...existingFiles, createdFile]);
      const missingFieldsPatch = fillMissingWorkFields(existingWork, incomingFillable);
      const workPatch: WorkPatch = {
        ...missingFieldsPatch,
        ...(nextCoverKey !== existingWork.coverKey ? { coverKey: nextCoverKey } : {}),
      };

      if (Object.keys(workPatch).length > 0) {
        await workRepo.update(existingWork.id, workPatch);
      }
    });
  }

  async function rollbackBlobs(stored: StoredMessage): Promise<void> {
    const keys = [stored.storageKey, ...(stored.coverKey !== null ? [stored.coverKey] : [])];
    await Promise.all(
      keys.map(async (key) => {
        try {
          await fileStore.delete(key);
        } catch {
          // Best-effort cleanup when Dexie transaction rolls back.
        }
      }),
    );
  }

  async function processTask(task: QueuedTask): Promise<void> {
    const inspectResult = await requestInspect(task.id, task.file);
    if (inspectResult.type === 'error') {
      handleWorkerError(task.id, inspectResult);
      return;
    }

    let existingDuplicate;
    try {
      existingDuplicate = await workFileRepo.findActiveBySourceSha256(inspectResult.sourceSha256);
    } catch {
      updateItem(task.id, { state: 'error', message: IMPORT_ERROR_MESSAGES.unknown });
      return;
    }

    if (existingDuplicate !== undefined) {
      updateItem(task.id, { state: 'duplicate' });
      return;
    }

    let bookMeta: BookMetadata | null = null;
    if (inspectResult.format === 'epub' || inspectResult.format === 'pdf') {
      updateItem(task.id, { state: 'extracting' });
      try {
        bookMeta =
          inspectResult.format === 'epub' ? await readEpub(task.file) : await readPdf(task.file);
      } catch (error) {
        const message =
          error instanceof ImportAdapterError ? error.message : IMPORT_ERROR_MESSAGES.unknown;
        updateItem(task.id, { state: 'error', message });
        return;
      }
    }

    const workFileId = newId();
    const storeResult = await requestStore({
      type: 'store',
      fileId: task.id,
      workFileId,
      file: task.file,
      format: inspectResult.format,
      cover: bookMeta?.cover ?? null,
    });

    if (storeResult.type === 'error') {
      handleWorkerError(task.id, storeResult);
      return;
    }

    updateItem(task.id, { state: 'saving' });

    try {
      await persistImportedFile(task, inspectResult, bookMeta, workFileId, storeResult);
      updateItem(task.id, { state: 'done' });
    } catch {
      await rollbackBlobs(storeResult);
      updateItem(task.id, { state: 'error', message: IMPORT_ERROR_MESSAGES.unknown });
    }
  }

  async function pump(): Promise<void> {
    if (running) {
      return;
    }
    running = true;
    try {
      if (!persistentRequested) {
        persistentRequested = true;
        await ensurePersistentStorage().catch(() => false);
      }

      while (pendingTasks.length > 0) {
        const nextTask = pendingTasks.shift();
        if (!nextTask) {
          break;
        }
        const current = snapshot.find((item) => item.id === nextTask.id);
        if (!current || current.state !== 'queued') {
          continue;
        }
        await processTask(nextTask);
      }
    } finally {
      running = false;
    }
  }

  return {
    add(files: readonly File[], batchKind: BatchComicKind): void {
      if (files.length === 0) {
        return;
      }

      const addedItems: ImportQueueItem[] = [];
      for (const file of files) {
        const id = newId();
        pendingTasks.push({ id, file, batchKind });
        addedItems.push({
          id,
          fileName: file.name,
          state: 'queued',
        });
      }

      snapshot = [...snapshot, ...addedItems];
      notify();
      void pump();
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getSnapshot(): readonly ImportQueueItem[] {
      return snapshot;
    },
  };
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

let singletonQueue: ImportQueue | null = null;

/**
 * Lazily creates the app-wide import coordinator backed by a single module Web Worker,
 * so imports keep running across route transitions.
 */
export function getImportQueue(): ImportQueue {
  if (!singletonQueue) {
    singletonQueue = createImportQueue({ port: createLazyBrowserWorkerPort() });
  }
  return singletonQueue;
}

/** Test helper: overrides or resets the app-wide import queue singleton. */
export function setImportQueueForTests(queue: ImportQueue | null): void {
  singletonQueue = queue;
}

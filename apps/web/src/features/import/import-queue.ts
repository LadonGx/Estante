import {
  cleanComicTitle,
  computeSortIndex,
  DEFAULT_APP_SETTINGS,
  defaultWorkFields,
  formatFileLabel,
  newId,
  parseComicFileNames,
  toSortTitle,
  type FileFormat,
  type ParsedComicName,
  type Work,
  type WorkFile,
} from '@estante/shared';
import { getFileStore, type FileStore } from '../../data/file-store';
import { appSettingsRepo, workFileRepo, workRepo } from '../../data/repos';
import type { WorkPatch } from '../../data/repos/work-repo';
import { ensurePersistentStorage as defaultEnsurePersistentStorage } from '../../data/storage';
import { isQuotaError } from '../reader/quota-error';
import {
  fillMissingWorkFields,
  normalizeSeriesKey,
  resolveKind,
  titleFromFileName,
  workCoverKey,
  type BatchComicKind,
  type WorkFillableFields,
} from './grouping';
import {
  IMPORT_ERROR_MESSAGES,
  IMPORT_QUEUE_ERROR_MESSAGES,
  type ErrorMessage,
  type ImportState,
  type ImportWorkerRequest,
  type ImportWorkerResponse,
  type InspectedMessage,
  type StoredMessage,
} from './messages';
import {
  getReimportJob,
  reimportFile,
  runAsReimportJob,
  saveRestoredRecord,
  type ReimportOutcome,
  type ReimportStep,
} from './reimport-file';
import { ImportAdapterError, type BookMetadata } from './types';
import { createLazyBrowserWorkerPort, type CallbackWorkerPort } from './worker-port';

export type { BatchComicKind } from './grouping';
export { createLazyBrowserWorkerPort, type CallbackWorkerPort } from './worker-port';

export type ImportOutcome = 'joined' | 'new' | 'new-with-synopsis' | 'duplicate' | 'restored';

export interface ImportQueueItem {
  readonly id: string;
  readonly fileName: string;
  /** The interpreted name ("Crônicas da Neblina, Cap. 5"); the clean file name until then. */
  readonly displayName: string;
  readonly state: ImportState;
  readonly percent?: number;
  readonly message?: string;
  /** Set on finished and duplicate items. */
  readonly workId?: string;
  /** `FileStore` key of this file's cover; absent when it has none. */
  readonly coverKey?: string;
  /** Set on finished and duplicate items. */
  readonly outcome?: ImportOutcome;
}

export interface ImportQueueStatus {
  readonly state: 'idle' | 'running' | 'paused';
  /** Estimate for the next file; `null` when unknown. Only while paused. */
  readonly missingBytes: number | null;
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
  /** Same object until something changes; notified through `subscribe`. */
  getStatus(): ImportQueueStatus;
  /** Only acts while paused. */
  resume(): void;
  /** Failed, paused or waiting items only. */
  remove(itemId: string): void;
}

/** One `add()` call: its names are read together, once. */
interface Batch {
  readonly tasks: QueuedTask[];
}

interface QueuedTask {
  readonly id: string;
  readonly file: File;
  readonly batchKind: BatchComicKind;
  readonly batch: Batch;
  /** Made when the batch starts; `parsed` is `null` with "Organizar pelo nome" off. */
  plan?: { readonly parsed: ParsedComicName | null };
  /** A restored file whose bytes are stored but whose record could not be changed. */
  unsaved?: { readonly workFileId: string; readonly sha256: string; readonly sizeBytes: number };
}

type ItemPatch = Partial<Omit<ImportQueueItem, 'id' | 'fileName' | 'state'>> & {
  readonly state: ImportState;
};

interface SavedImport {
  readonly workId: string;
  readonly outcome: 'joined' | 'new' | 'new-with-synopsis';
  readonly displayName: string;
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

/** "Crônicas da Neblina, Cap. 5"; only the title when there is neither number nor volume. */
function withFileLabel(title: string, volume: number | null, number: number | null): string {
  if (volume === null && number === null) return title;
  return `${title}, ${formatFileLabel({ volume, number, fallback: '' })}`;
}

/** The name of what was really stored: only a series carries its volume and chapter. */
function storedName(work: Work, file: Pick<WorkFile, 'volume' | 'number'>): string {
  return work.seriesKey === null ? work.title : withFileLabel(work.title, file.volume, file.number);
}

function isComicName(fileName: string): boolean {
  return /\.cb[zr]$/i.test(fileName.trim());
}

function plannedName(fileName: string, parsed: ParsedComicName | null): string {
  if (parsed === null) return titleFromFileName(fileName);
  if (parsed.series === null) return cleanComicTitle(fileName);
  return withFileLabel(parsed.series, parsed.volume, parsed.chapter);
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
  let status: ImportQueueStatus = { state: 'idle', missingBytes: null };
  const listeners = new Set<() => void>();
  /** In the order they run. While paused, the file that did not fit stays at the front. */
  const pendingTasks: QueuedTask[] = [];
  let running = false;
  let paused = false;
  let missingBytes: number | null = null;
  /** The file the loop is on: it may still read "queued", and it is not waiting anymore. */
  let activeId: string | null = null;
  let persistentRequested = false;
  let pendingStep: PendingWorkerStep | null = null;

  function syncStatus(): void {
    const state = paused ? 'paused' : running || pendingTasks.length > 0 ? 'running' : 'idle';
    if (state !== status.state || missingBytes !== status.missingBytes) {
      status = { state, missingBytes };
    }
  }

  /** Listeners may call back into the queue: change everything first, then call this. */
  function notify(): void {
    syncStatus();
    for (const listener of [...listeners]) {
      // A screen that breaks must not stop the queue, nor the others that listen.
      try {
        listener();
      } catch (error) {
        console.error('A listener of the import queue failed', error);
      }
    }
  }

  function updateItem(id: string, patch: ItemPatch): void {
    let changed = false;
    const next = snapshot.map((item): ImportQueueItem => {
      if (item.id !== id) {
        return item;
      }
      changed = true;
      // `percent` and `message` belong to one state only.
      return { id, fileName: item.fileName, displayName: item.displayName, ...patch };
    });
    if (changed) {
      snapshot = next;
      notify();
    }
  }

  function rename(id: string, displayName: string): void {
    snapshot = snapshot.map((item) => (item.id === id ? { ...item, displayName } : item));
    notify();
  }

  /** How much the file at the front lacks, going by the browser's estimate. */
  async function estimateMissing(task: QueuedTask): Promise<number | null> {
    // Its bytes are stored already.
    if (task.unsaved !== undefined) return null;
    try {
      const { usedBytes, quotaBytes } = await fileStore.usage();
      if (quotaBytes === null) return null;
      const missing = task.file.size - (quotaBytes - usedBytes);
      return missing > 0 ? missing : null;
    } catch {
      return null;
    }
  }

  async function pause(task: QueuedTask): Promise<void> {
    const estimate = await estimateMissing(task);
    pendingTasks.unshift(task);
    activeId = null;
    paused = true;
    missingBytes = estimate;
    updateItem(task.id, { state: 'paused' });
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

  async function handleWorkerError(task: QueuedTask, error: ErrorMessage): Promise<void> {
    if (error.reason === 'quota') {
      await pause(task);
      return;
    }
    const message =
      error.message.trim().length > 0 ? error.message : IMPORT_ERROR_MESSAGES[error.reason];
    updateItem(task.id, { state: 'error', message });
  }

  /** Reads the setting and the series once, and every name of the batch together. */
  async function planBatch(batch: Batch): Promise<void> {
    const settings = await appSettingsRepo.get();
    const organize = settings?.organizeByFileName ?? DEFAULT_APP_SETTINGS.organizeByFileName;
    const seriesKeys = organize ? await workRepo.listComicSeriesKeys() : null;
    // A file removed while waiting, or during the reads above, vouches for nothing.
    const listed = new Set(snapshot.map((item) => item.id));
    const tasks = batch.tasks.filter((task) => listed.has(task.id));
    const parsed =
      seriesKeys === null
        ? null
        : parseComicFileNames(
            tasks.map((task) => task.file.name),
            seriesKeys,
          );

    const names = new Map<string, string>();
    tasks.forEach((task, index) => {
      task.plan = { parsed: parsed?.[index] ?? null };
      names.set(task.id, plannedName(task.file.name, task.plan.parsed));
    });
    snapshot = snapshot.map((item) => {
      const displayName = names.get(item.id);
      // An item that already ended keeps the name it ended with.
      const open = item.state !== 'error' && item.state !== 'done' && item.state !== 'duplicate';
      return displayName !== undefined && open ? { ...item, displayName } : item;
    });
    notify();
  }

  async function persistImportedFile(
    task: QueuedTask,
    inspected: InspectedMessage,
    bookMeta: BookMetadata | null,
    workFileId: string,
    stored: StoredMessage,
  ): Promise<SavedImport> {
    const isBookOrPdf = inspected.format === 'epub' || inspected.format === 'pdf';
    const storedFormat: FileFormat = inspected.format === 'cbr' ? 'cbz' : inspected.format;
    const comicInfo = isBookOrPdf ? null : stored.comicInfo;
    // The name was read by its extension: a `.cbz` that is a book or a PDF does not count.
    const parsed = isBookOrPdf ? null : (task.plan?.parsed ?? null);

    // `ComicInfo.xml` wins field by field; the file name only fills what is missing.
    const rawSeries = isBookOrPdf
      ? (bookMeta?.series ?? null)
      : (cleanNullableString(comicInfo?.series) ?? parsed?.series ?? null);
    const rawTitle = isBookOrPdf ? (bookMeta?.title ?? null) : (comicInfo?.title ?? null);
    const metadataTitle = cleanNullableString(rawTitle);

    const seriesKey = normalizeSeriesKey(rawSeries);
    const seriesDisplayTitle = rawSeries !== null ? rawSeries.trim().replace(/\s+/g, ' ') : '';

    const number = isBookOrPdf
      ? null
      : (normalizeFiniteNumber(comicInfo?.number) ?? parsed?.chapter ?? null);

    const volume = isBookOrPdf
      ? inspected.format === 'epub'
        ? normalizeFiniteNumber(bookMeta?.seriesIndex)
        : null
      : (normalizeFiniteNumber(comicInfo?.volume) ?? parsed?.volume ?? null);

    const incomingFillable: WorkFillableFields = {
      authors: cleanStringArray(
        isBookOrPdf ? (bookMeta?.authors ?? []) : (comicInfo?.writers ?? []),
      ),
      description: cleanNullableString(
        isBookOrPdf ? (bookMeta?.description ?? null) : (comicInfo?.summary ?? null),
      ),
      genres: cleanStringArray(isBookOrPdf ? [] : (comicInfo?.genres ?? [])),
      year: isBookOrPdf ? null : normalizeYear(comicInfo?.year),
    };

    const pageCount =
      inspected.format === 'pdf'
        ? normalizePageCount(bookMeta?.pageCount ?? stored.pageCount)
        : inspected.format === 'epub'
          ? null
          : normalizePageCount(stored.pageCount);

    const fallbackTitle =
      metadataTitle ??
      (parsed !== null ? cleanComicTitle(task.file.name) : titleFromFileName(task.file.name));
    // Without a marker or an accepted number, the parsed title is just the cleaned name.
    const hasNumbers = parsed !== null && (parsed.volume !== null || parsed.chapter !== null);
    const title = metadataTitle ?? (hasNumbers ? parsed.title : null);
    const label = formatFileLabel({ volume, number, fallback: fallbackTitle });
    const pickedFileName = task.file.name.trim().length > 0 ? task.file.name : fallbackTitle;
    const importedAt = new Date().toISOString();

    const newFile = (workId: string, sortIndex: number) => ({
      workId,
      fileName: pickedFileName,
      format: storedFormat,
      originalFormat: inspected.format,
      sizeBytes: stored.sizeBytes,
      sourceSha256: inspected.sourceSha256,
      sha256: stored.sha256,
      storageKey: stored.storageKey,
      coverKey: stored.coverKey,
      label,
      title,
      number,
      volume,
      sortIndex,
      pageCount,
      importedAt,
    });

    return workRepo.inWorkTransaction(async () => {
      // Comics and books do not mix: only a work that already holds this family takes the file.
      // Looked at here, inside the transaction that writes.
      const sameSeries = seriesKey !== null ? await workRepo.listBySeriesKey(seriesKey) : [];
      let existingWork: Work | undefined;
      let existingFiles: WorkFile[] = [];
      for (const candidate of sameSeries) {
        const files = await workFileRepo.listByWork(candidate.id);
        if (files.some((file) => file.format === storedFormat)) {
          existingWork = candidate;
          existingFiles = files;
          break;
        }
      }

      if (!existingWork) {
        const workTitle =
          seriesKey !== null && seriesDisplayTitle.length > 0 ? seriesDisplayTitle : fallbackTitle;

        const kind = resolveKind({
          format: inspected.format,
          comicInfoKind: comicInfo?.kind ?? null,
          batchKind: task.batchKind,
        });

        const createdWork = await workRepo.create({
          title: workTitle,
          sortTitle: toSortTitle(workTitle),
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
        const createdFile = await workFileRepo.create(newFile(createdWork.id, sortIndex), {
          id: workFileId,
        });
        return {
          workId: createdWork.id,
          outcome:
            createdWork.description !== null && createdWork.description.trim().length > 0
              ? 'new-with-synopsis'
              : 'new',
          displayName: storedName(createdWork, createdFile),
        };
      }

      const sortIndex = computeSortIndex({
        number,
        volume,
        existingSortIndexes: existingFiles.map((file) => file.sortIndex),
      });
      const createdFile = await workFileRepo.create(newFile(existingWork.id, sortIndex), {
        id: workFileId,
      });

      const nextCoverKey = workCoverKey([...existingFiles, createdFile]);
      const missingFieldsPatch = fillMissingWorkFields(existingWork, incomingFillable);
      const workPatch: WorkPatch = {
        ...missingFieldsPatch,
        ...(nextCoverKey !== existingWork.coverKey ? { coverKey: nextCoverKey } : {}),
      };

      if (Object.keys(workPatch).length > 0) {
        await workRepo.update(existingWork.id, workPatch);
      }
      return {
        workId: existingWork.id,
        outcome: 'joined',
        displayName: storedName(existingWork, createdFile),
      };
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

  /** Ends an item whose file is in the library: a duplicate, or one that came back. */
  async function finishKnownFile(
    task: QueuedTask,
    file: WorkFile,
    outcome: 'duplicate' | 'restored',
  ): Promise<void> {
    // Only the name shown is at stake: a failed read keeps the one from the file name.
    const work = await workRepo.get(file.workId).catch(() => undefined);
    updateItem(task.id, {
      state: outcome === 'duplicate' ? 'duplicate' : 'done',
      outcome,
      workId: file.workId,
      ...(file.coverKey !== null ? { coverKey: file.coverKey } : {}),
      ...(work !== undefined ? { displayName: storedName(work, file) } : {}),
    });
  }

  async function showRestore(
    task: QueuedTask,
    file: WorkFile,
    result: ReimportOutcome,
  ): Promise<void> {
    if (result.status === 'done') {
      delete task.unsaved;
      await finishKnownFile(task, file, 'restored');
      return;
    }
    if (result.status === 'gone') {
      updateItem(task.id, {
        state: 'error',
        message: IMPORT_QUEUE_ERROR_MESSAGES.removedWhileRestoring,
      });
      return;
    }
    if (result.reason === 'quota') {
      if (result.unsaved !== undefined) task.unsaved = { workFileId: file.id, ...result.unsaved };
      await pause(task);
      return;
    }
    const message =
      result.unsaved !== undefined
        ? IMPORT_QUEUE_ERROR_MESSAGES.restoreNotSaved
        : IMPORT_ERROR_MESSAGES[result.cause ?? 'unknown'];
    updateItem(task.id, { state: 'error', message });
  }

  function showRestoreStep(id: string, step: ReimportStep): void {
    updateItem(id, {
      state: step.phase,
      ...(step.phase === 'reading' ? { percent: step.percent } : {}),
    });
  }

  /** The queue's own worker, handed to one re-import: `terminate` only lets go of it. */
  function borrowPort(): CallbackWorkerPort & { terminate(): void } {
    const releases: (() => void)[] = [];
    return {
      postMessage: (message) => port.postMessage(message),
      onMessage(listener) {
        const release = port.onMessage(listener);
        releases.push(release);
        return release;
      },
      onError(listener) {
        const release = port.onError?.(listener) ?? (() => undefined);
        releases.push(release);
        return release;
      },
      terminate() {
        for (const release of releases) release();
      },
    };
  }

  async function readCover(picked: File, format: 'epub' | 'pdf'): Promise<Blob | null> {
    return (await (format === 'epub' ? readEpub(picked) : readPdf(picked))).cover;
  }

  /** Whether the bytes are gone. Only a confirmed absence counts: other errors are thrown. */
  async function isMissing(key: string): Promise<boolean> {
    try {
      return (await fileStore.get(key)).size === 0;
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'name' in error) {
        if (error.name === 'NotFoundError') return true;
      }
      throw error;
    }
  }

  /** The record exists: says duplicate, or stores the lost bytes again (spec 12's re-import). */
  async function handleKnownFile(
    task: QueuedTask,
    file: WorkFile,
    inspected: InspectedMessage,
  ): Promise<void> {
    for (;;) {
      const other = getReimportJob(file.id);
      if (other !== undefined) {
        updateItem(task.id, { state: 'saving' });
        const result = await other;
        // Someone picked another file in the reader: nothing was written, this one can still try.
        if (result.status === 'error' && result.reason === 'different') continue;
        await showRestore(task, file, result);
        return;
      }

      const missing = await isMissing(file.storageKey);
      // Started while we looked: wait for it instead of writing beside it.
      if (getReimportJob(file.id) !== undefined) continue;

      // From here to `runAsReimportJob` nothing may be awaited, or a second writer could start.
      const unsaved = task.unsaved?.workFileId === file.id ? task.unsaved : undefined;
      if (!missing && unsaved === undefined) {
        await finishKnownFile(task, file, 'duplicate');
        return;
      }

      const result = await runAsReimportJob(file.id, (report) => {
        if (!missing && unsaved !== undefined) {
          return saveRestoredRecord(file, unsaved, fileStore);
        }
        return reimportFile(
          file,
          task.file,
          (step) => {
            report(step);
            showRestoreStep(task.id, step);
          },
          { createPort: borrowPort, fileStore, readCover, inspected },
        );
      });
      await showRestore(task, file, result);
      return;
    }
  }

  async function processTask(task: QueuedTask): Promise<void> {
    if (task.plan === undefined) {
      try {
        await planBatch(task.batch);
      } catch (error) {
        // Never import with other rules than the person's.
        console.error('Could not prepare the import', error);
        updateItem(task.id, { state: 'error', message: IMPORT_QUEUE_ERROR_MESSAGES.libraryRead });
        return;
      }
    }

    const inspectResult = await requestInspect(task.id, task.file);
    if (inspectResult.type === 'error') {
      await handleWorkerError(task, inspectResult);
      return;
    }
    const isBookOrPdf = inspectResult.format === 'epub' || inspectResult.format === 'pdf';
    if (isBookOrPdf && isComicName(task.file.name)) {
      rename(task.id, titleFromFileName(task.file.name));
    }

    try {
      const existing = await workFileRepo.findActiveBySourceSha256(inspectResult.sourceSha256);
      if (existing !== undefined) {
        await handleKnownFile(task, existing, inspectResult);
        return;
      }
    } catch (error) {
      console.error('Could not check the library', error);
      updateItem(task.id, { state: 'error', message: IMPORT_QUEUE_ERROR_MESSAGES.lookup });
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
      await handleWorkerError(task, storeResult);
      return;
    }

    updateItem(task.id, { state: 'saving' });

    let saved: SavedImport;
    try {
      saved = await persistImportedFile(task, inspectResult, bookMeta, workFileId, storeResult);
    } catch (error) {
      await rollbackBlobs(storeResult);
      if (isQuotaError(error)) {
        await pause(task);
        return;
      }
      updateItem(task.id, { state: 'error', message: IMPORT_ERROR_MESSAGES.unknown });
      return;
    }
    // Committed: from here on nothing may delete the bytes, the file is in the library.
    updateItem(task.id, {
      state: 'done',
      ...saved,
      ...(storeResult.coverKey !== null ? { coverKey: storeResult.coverKey } : {}),
    });
  }

  async function pump(): Promise<void> {
    if (running || paused || pendingTasks.length === 0) {
      return;
    }
    running = true;
    try {
      if (!persistentRequested) {
        persistentRequested = true;
        await ensurePersistentStorage().catch(() => false);
      }

      while (!paused) {
        const task = pendingTasks.shift();
        if (!task) {
          break;
        }
        activeId = task.id;
        try {
          await processTask(task);
        } catch (error) {
          console.error('Could not import the file', error);
          updateItem(task.id, { state: 'error', message: IMPORT_ERROR_MESSAGES.unknown });
        }
      }
    } finally {
      running = false;
      activeId = null;
      // After `running`: a listener that adds files now starts the loop again.
      notify();
    }
  }

  return {
    add(files: readonly File[], batchKind: BatchComicKind): void {
      if (files.length === 0) {
        return;
      }

      const batch: Batch = { tasks: [] };
      const addedItems: ImportQueueItem[] = [];
      for (const file of files) {
        const id = newId();
        batch.tasks.push({ id, file, batchKind, batch });
        addedItems.push({
          id,
          fileName: file.name,
          displayName: cleanComicTitle(file.name),
          state: 'queued',
        });
      }

      pendingTasks.push(...batch.tasks);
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

    getStatus(): ImportQueueStatus {
      return status;
    },

    resume(): void {
      if (!paused) {
        return;
      }
      paused = false;
      missingBytes = null;
      snapshot = snapshot.map((item) =>
        item.state === 'paused'
          ? { id: item.id, fileName: item.fileName, displayName: item.displayName, state: 'queued' }
          : item,
      );
      notify();
      void pump();
    },

    remove(itemId: string): void {
      const item = snapshot.find((candidate) => candidate.id === itemId);
      if (!item || !['error', 'paused', 'queued'].includes(item.state)) {
        return;
      }
      if (item.state === 'queued' && itemId === activeId) {
        return;
      }
      const index = pendingTasks.findIndex((task) => task.id === itemId);
      if (index >= 0) {
        pendingTasks.splice(index, 1);
      }
      snapshot = snapshot.filter((candidate) => candidate.id !== itemId);

      const next = pendingTasks[0];
      if (paused && next === undefined) {
        paused = false;
        missingBytes = null;
      } else if (paused && next !== undefined && index === 0) {
        // The estimate was for the file that just left.
        missingBytes = null;
        void estimateMissing(next).then((estimate) => {
          if (!paused || pendingTasks[0] !== next || estimate === missingBytes) return;
          missingBytes = estimate;
          notify();
        });
      }
      notify();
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

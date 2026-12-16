import type { FileFormat, WorkKind } from '@estante/shared';

/** Format detected by magic bytes. `cbr` is converted to `cbz` before it is stored. */
export type ImportFormat = FileFormat | 'cbr';

/**
 * Per-file state shown in the queue. The worker only reports `reading`, `converting`, `extracting`
 * and `saving`; `queued`, `done`, `duplicate`, `error` and `cancelled` belong to the coordinator.
 */
export type ImportState =
  | 'queued'
  | 'reading'
  | 'converting'
  | 'extracting'
  | 'saving'
  | 'done'
  | 'duplicate'
  | 'error'
  | 'cancelled';

export type WorkerImportState = Extract<
  ImportState,
  'reading' | 'converting' | 'extracting' | 'saving'
>;

/** Queue labels (PT-BR). `error` is shown as `Erro: <message>`. */
export const IMPORT_STATE_LABELS: Readonly<Record<ImportState, string>> = {
  queued: 'Na fila',
  reading: 'Lendo',
  converting: 'Convertendo CBR → CBZ',
  extracting: 'Extraindo capa e dados',
  saving: 'Salvando',
  done: 'Concluído',
  duplicate: 'Já está na biblioteca',
  error: 'Erro',
  cancelled: 'Cancelado',
};

/**
 * `ComicInfo.xml`, already parsed and normalized. Every field is optional in the source file:
 * missing or empty values are `null` (`[]` for lists).
 */
export interface ComicInfo {
  series: string | null;
  /** `Number`, parsed as a number (`"1.5"` → 1.5); not numeric → `null`. */
  number: number | null;
  volume: number | null;
  title: string | null;
  /** `Writer`, split on commas and trimmed. */
  writers: string[];
  summary: string | null;
  /** `Genre`, split on commas and trimmed. */
  genres: string[];
  year: number | null;
  /** `Manga`: `Yes` / `YesAndRightToLeft` → `manga`, `No` → `comic`, missing or other → `null`. */
  kind: Extract<WorkKind, 'manga' | 'comic'> | null;
}

export type ImportErrorReason = 'unsupported' | 'corrupt' | 'encrypted' | 'quota' | 'unknown';

// main → worker

/** Detect the format and compute `sourceSha256` (streaming). Writes nothing. */
export interface InspectRequest {
  type: 'inspect';
  fileId: string;
  file: File;
}

/**
 * Convert if needed, extract cbz metadata and cover, and write the file then the cover to the
 * `FileStore` under `fileKey(workFileId, …)` / `coverKey(workFileId)`. `cover` is the ready
 * thumbnail for epub/pdf (made on the main thread); `null` for cbz/cbr, whose cover the worker makes.
 */
export interface StoreRequest {
  type: 'store';
  fileId: string;
  workFileId: string;
  file: File;
  format: ImportFormat;
  cover: Blob | null;
}

export type ImportWorkerRequest = InspectRequest | StoreRequest;

// worker → main

export interface ProgressMessage {
  type: 'progress';
  fileId: string;
  state: WorkerImportState;
  percent?: number;
}

export interface InspectedMessage {
  type: 'inspected';
  fileId: string;
  format: ImportFormat;
  sourceSha256: string;
}

/**
 * Both blobs are written. For epub/pdf `sha256` equals `sourceSha256`, `pageCount` is `null`
 * (the main thread knows it) and `comicInfo` is `null`.
 */
export interface StoredMessage {
  type: 'stored';
  fileId: string;
  storageKey: string;
  coverKey: string | null;
  sha256: string;
  sizeBytes: number;
  pageCount: number | null;
  comicInfo: ComicInfo | null;
}

/** Nothing of this file is left in the `FileStore`. `message` is PT-BR, ready for the queue. */
export interface ErrorMessage {
  type: 'error';
  fileId: string;
  reason: ImportErrorReason;
  message: string;
}

export type ImportWorkerResponse =
  ProgressMessage | InspectedMessage | StoredMessage | ErrorMessage;

/** PT-BR messages for the error reasons the worker can report. */
export const IMPORT_ERROR_MESSAGES: Readonly<Record<ImportErrorReason, string>> = {
  unsupported: 'Formato não suportado',
  corrupt: 'Arquivo corrompido ou ilegível',
  encrypted: 'Arquivo protegido por senha',
  quota: 'Espaço insuficiente no dispositivo',
  unknown: 'Não foi possível importar o arquivo',
};

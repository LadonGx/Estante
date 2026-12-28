import type { FileFormat, WorkKind } from '@estante/shared';

/** Format detected by magic bytes. `cbr` is converted to `cbz` before it is stored. */
export type ImportFormat = FileFormat | 'cbr';

/**
 * Per-file state shown in the queue. The worker only reports `reading`, `converting`, `extracting`
 * and `saving`; `queued`, `paused`, `done`, `duplicate` and `error` belong to the coordinator.
 */
export type ImportState =
  | 'queued'
  | 'reading'
  | 'converting'
  | 'extracting'
  | 'saving'
  | 'paused'
  | 'done'
  | 'duplicate'
  | 'error';

export type WorkerImportState = Extract<
  ImportState,
  'reading' | 'converting' | 'extracting' | 'saving'
>;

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
  unsupported: 'Este formato não é aceito. Importe um CBZ, CBR, EPUB ou PDF.',
  corrupt: 'O arquivo está corrompido. Tente exportar de novo.',
  encrypted: 'O arquivo tem senha. Salve uma cópia sem senha e importe.',
  quota: 'Falta espaço neste aparelho. Libere espaço e continue a fila.',
  unknown: 'Não deu para importar. Remova este item e tente de novo.',
};

/** PT-BR messages for what only the queue can run into. */
export const IMPORT_QUEUE_ERROR_MESSAGES = {
  libraryRead: 'Não deu para ler sua biblioteca. Remova este item e importe de novo.',
  lookup: 'Não deu para conferir o que já está salvo. Remova este item e importe de novo.',
  restoreNotSaved: 'O arquivo voltou, mas a biblioteca não foi atualizada. Abra a obra e confira.',
  removedWhileRestoring:
    'A obra foi removida no meio do caminho. Remova este item e importe de novo.',
} as const;

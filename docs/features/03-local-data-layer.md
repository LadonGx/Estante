# 03 — Local data layer

**Phase:** 1 · **Status:** planned
**Depends on:** 01, 02

## Goal
Every later feature reads and writes the library through one typed, sync-ready local layer: **Dexie** for records and a **`FileStore`** for binary files.

## Scope
- Zod schemas in `@estante/shared` for all records below; every record extends `baseRecordSchema` (01).
- Dexie database `estante` (version 1) in `apps/web/src/data/db.ts` with the tables and indexes below.
- Repository functions per table (`apps/web/src/data/repos/*.ts`) — the **only** code allowed to touch Dexie. Every write sets `updatedAt`; deletes are **soft** (`deletedAt`), and every read filters soft-deleted rows by default.
- `FileStore` interface with an **OPFS** implementation (`apps/web/src/data/file-store/opfs-file-store.ts`). Android implementation comes in Phase 2.
  - **Writes (`put`) run only inside a Web Worker** (in Phase 1, the import worker from 04) using `createSyncAccessHandle()` (Chrome 102+, Firefox 111+, Safari 15.2+). No `createWritable()` fallback: nothing writes to OPFS from the main thread.
  - `get`, `delete` and `usage` are used from the main thread.
  - `isOpfsAvailable()`: calls `navigator.storage.getDirectory()` inside `try/catch` (it is missing or throws in some private-browsing modes). Used by 11 for the unsupported-browser screen.
- **Reading-order and progress rules** as pure functions in `packages/shared/src/domain/` (used by 04, 05, 06, 07–10 — they live here so earlier features do not depend on later ones).
- Call `navigator.storage.persist()` once on first import (helper exported here, used in 04).
- Migrate the Settings from 02 (`localStorage`) into `AppSettings`. Whenever `AppSettings.theme` is written, also mirror the theme name to `localStorage['estante:theme']` (non-sensitive; read only by the pre-paint script from 02 to avoid a theme flash).

## Out of scope
Import logic, UI, any server sync.

## Contract
```ts
// all ids: UUID v7 via newId(); all dates: ISO strings; base fields omitted below
type WorkKind = 'manga' | 'comic' | 'book' | 'document';
type FileFormat = 'cbz' | 'epub' | 'pdf';           // .cbr is converted to cbz at import

Work {
  title: string; sortTitle: string;                 // sortTitle: lowercase, no accents, leading articles kept
  seriesKey: string | null;                         // normalized series name used for grouping; null = standalone
  kind: WorkKind;
  authors: string[]; description: string | null; genres: string[]; year: number | null;
  coverKey: string | null;                          // = coverKey of its first file by compareWorkFiles
  lastReadAt: string | null;                        // denormalized max(Progress.lastReadAt) of its files; written only by progressRepo
  hiddenFromHistoryAt: string | null;               // set by workRepo.hideFromHistory (10); cleared by recordReadingSession
  source: { type: 'local' } | { type: 'group'; groupId: string; state: 'active' | 'closed' }; // group used from Phase 4
}
WorkFile {
  workId: string;
  fileName: string;                                 // original name, shown only in technical details
  format: FileFormat; originalFormat: FileFormat | 'cbr';
  sizeBytes: number;
  sourceSha256: string;                             // SHA-256 of the bytes the user picked — dedup at import (04)
  sha256: string;                                   // SHA-256 of the stored bytes; equals sourceSha256 except for converted .cbr
  storageKey: string;                               // FileStore key of the file
  coverKey: string | null;                          // FileStore key of this file's thumbnail
  label: string;                                    // formatFileLabel (below)
  title: string | null;                             // metadata title; shown as a second line in file lists, never inside label
  number: number | null; volume: number | null;     // from metadata when available
  sortIndex: number;                                // rule below
  pageCount: number | null;
  importedAt: string;
}
type Locator =
  | { type: 'cbz'; pageIndex: number; total: number }    // 0-based: index of the image entry in the archive
  | { type: 'epub'; cfi: string; fraction: number }
  | { type: 'pdf'; pageNumber: number; total: number };  // 1-based: pdf.js getPage(1..N)
// Persistence keeps each engine's native base on purpose. The UI always shows pages 1-based.
Progress {                                          // one per WorkFile (unique index on workFileId)
  workId: string; workFileId: string;
  locator: Locator | null;                          // null = open from the start
  fraction: number;                                 // 0..1
  completed: boolean;                               // sticky: only markUnread sets it back to false
  lastReadAt: string | null;                        // set only by reading in a reader (recordReadingSession); never by manual marks
}
ReaderSettings {                                    // one per Work (unique index on workId)
  workId: string;
  visual: { mode: 'single' | 'longStrip'; direction: 'rtl' | 'ltr' | null; background: 'default' | 'oled' | 'white'; fit: 'screen' | 'width' };
  // direction null = follow Work.kind (manga → rtl, others → ltr). It gets a value only when the user picks a direction explicitly.
  text:   { theme: 'paper' | 'sepia' | 'dark' | 'oled'; font: 'serif' | 'sans'; fontSize: number; columnWidthCh: number };
}
Category { name: string; sortIndex: number }
WorkCategory { workId: string; categoryId: string }  // N:N, unique compound index
AppSettings { theme: 'matte' | 'oled' | 'light'; sidebar: boolean; gridDensity: 'comfortable' | 'compact' | 'list'; showContinueReading: boolean } // single row

interface FileStore {
  put(key: string, data: Blob): Promise<void>;     // worker only (createSyncAccessHandle)
  get(key: string): Promise<File>;                 // must allow random access (zip.js BlobReader, pdf.js)
  delete(key: string): Promise<void>;
  usage(): Promise<{ usedBytes: number; quotaBytes: number | null }>;
}
// keys: files/<workFileId>.<format>, covers/<workFileId>  (thumbnail: WebP, or JPEG where the browser cannot encode WebP)
```
Indexes: `Work: id, seriesKey, kind, lastReadAt, updatedAt`; `WorkFile: id, workId, sha256, sourceSha256, importedAt`; `Progress: id, &workFileId, workId, lastReadAt, updatedAt`; `ReaderSettings: id, &workId`; `Category: id`; `WorkCategory: id, &[workId+categoryId], categoryId`.

Defaults for `ReaderSettings` when none exists: `direction: null`, `single`, `default`, `screen`; text `dark`, `serif`, 100, 66. Effective direction = `direction ?? (kind === 'manga' ? 'rtl' : 'ltr')` (helper `effectiveDirection(settings, kind)`), so changing a work's kind (06) changes the direction unless the user set one explicitly.

### Repository rules (the only place these fields are written)
```ts
progressRepo.recordReadingSession(input: { workFileId: string; locator: Locator; fraction: number; reachedEnd: boolean }): Promise<void>;
// Called by the readers (07, 08, 09) only. One Dexie transaction:
//   Progress: locator = reachedEnd ? null : locator; fraction = reachedEnd ? 1 : fraction;
//             completed = existing?.completed || reachedEnd; lastReadAt = now
//   Work:     lastReadAt = now; hiddenFromHistoryAt = null
// (reachedEnd stores locator null, so the next open of a finished file starts over; rereading saves a locator again.)
progressRepo.markRead(workFileIds: string[]): Promise<void>;
// completed = true, fraction = 1, locator = null. lastReadAt untouched (manual marks never feed History or "Continuar lendo" ordering).
progressRepo.markUnread(workFileIds: string[]): Promise<void>;
// completed = false, fraction = 0, locator = null, lastReadAt = null; then Work.lastReadAt = max of the remaining files (or null).
workRepo.hideFromHistory(workId: string): Promise<void>;   // hiddenFromHistoryAt = now
workRepo.softDeleteFiles(workFileIds: string[]): Promise<void>;
workRepo.softDeleteWork(workId: string): Promise<void>;
// Soft-delete records in ONE Dexie transaction. A work left with no active file is soft-deleted too, with its
// WorkCategory links and ReaderSettings; Work.coverKey is re-pointed when its first file changes.
// Blob and cover deletion via FileStore happens only AFTER the transaction commits: never await FileStore (or any
// non-Dexie promise) inside a Dexie transaction — it commits early and the next Dexie call throws TransactionInactiveError.
// If blob deletion fails, the blob is orphaned (accepted in Phase 1; no cleanup sweep).
```

### Reading order and current file (`packages/shared/src/domain/`)
- `compareWorkFiles(a, b)`: `sortIndex` asc; ties → `volume` asc (nulls last) → natural compare of `fileName` → `importedAt` asc.
- **`sortIndex`** (set at import in 04 and when moving files in 06) = `number ?? volume ?? (highest sortIndex in the target work + 1, or 0)`. `volume` is **not** combined into the key: series whose older chapters carry `<Volume>` and newer ones do not (common in manga) must still sort by chapter number. Known limitation: a series whose `Number` restarts every volume sorts interleaved — fixed by hand with "Separar" (06).
- `formatFileLabel({ volume, number, fallback })`: `Vol. X · Cap. Y` / `Cap. Y` / `Vol. X` / `fallback` (metadata title, else file name without extension, underscores → spaces). Numbers kept as in metadata (`12.5` stays `12.5`).
- `resolveCurrentWorkFile(files, progressByFileId)` → `{ file, mode: 'start' | 'continue' | 'reread' }`, files ordered by `compareWorkFiles`:
  1. **In progress** = `lastReadAt !== null && !completed`. If any, return the one with the latest `lastReadAt` → `continue`.
  2. **Else, if some file is not completed:** anchor = the last completed file in reading order; return the first not-completed file after the anchor, or, if none, the first not-completed file overall. Mode `start` when no file has `completed` or `lastReadAt` yet, else `continue`. (The anchor is reading order, not time, so manual marks work and a Vol. 1 imported late does not pull the reader back.)
  3. **Else (all completed):** the first file → `reread`.
- `isInProgressWork(work, files, progress)`: `work.lastReadAt !== null` and `resolveCurrentWorkFile(...).mode !== 'reread'`. Used by "Continuar lendo" and the `Lendo` tab (05).

## Files / ownership
`packages/shared/src/schemas/*`, `packages/shared/src/domain/*`, `apps/web/src/data/*`.

## Acceptance criteria
- [ ] All schemas exported from `@estante/shared` and used to validate records before writing.
- [ ] No module outside `apps/web/src/data/repos/` imports Dexie.
- [ ] Soft-deleted records never appear in default reads; a `includeDeleted` option exists for future sync.
- [ ] Every write updates `updatedAt`; ids are always client-generated UUID v7.
- [ ] OPFS `FileStore` round-trips a 50 MB blob (written from a worker) and `get` returns a `File` usable with random access.
- [ ] `recordReadingSession`, `markRead`, `markUnread` and `hideFromHistory` follow the repository rules above: marking as read never sets `lastReadAt`; `markUnread` recomputes `Work.lastReadAt`; reading clears `hiddenFromHistoryAt`; `completed` is sticky.
- [ ] Deleting the last active file of a work soft-deletes the work; blobs are removed only after the Dexie transaction commits.
- [ ] `compareWorkFiles`, `sortIndex`, `formatFileLabel` and `resolveCurrentWorkFile` behave as specified (table tests).
- [ ] Settings from 02 survive the move to Dexie.

## Tests
Repos with `fake-indexeddb`: create/update/soft-delete/read filters, unique `Progress` per file, `ReaderSettings` defaults and `effectiveDirection` by kind, the four progress methods, delete cascade (with a `FileStore` double that records call order). `FileStore`: in-memory test double implementing the same interface + contract tests run against it.

Domain table tests (`packages/shared`): two files in progress (latest `lastReadAt` wins); files marked read by hand without reading; Vol. 1 imported after Vols. 2–3 were read; a series mixing files with and without `volume`; decimal chapters; all completed (`reread`); label formats.

## Design
None.

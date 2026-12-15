# 04 — Import pipeline

**Phase:** 1 · **Status:** planned
**Depends on:** 03

## Goal
The user drops or picks `.cbz`, `.cbr`, `.epub` and `.pdf` files and they land in the library, grouped into works, with cover and metadata — all processed on the device, without freezing the UI.

## Scope
- `/importar` screen: drop zone + file picker (multiple). Above the drop zone, one selector **"Quadrinhos sem tipo nos metadados: HQ | Mangá"** (default `HQ`); it applies only to `.cbz`/`.cbr` whose `ComicInfo.xml` is missing or has no `Manga` field — EPUB and PDF are not affected. A queue lists each file with state: `Na fila` → `Lendo` → `Convertendo CBR → CBZ` (only `.cbr`) → `Extraindo capa e dados` → `Salvando` → `Concluído` | `Já está na biblioteca` | `Erro: <motivo>` | `Cancelado`.
- **Split pipeline (decided).** A main-thread coordinator (`import-queue.ts`) processes **one file at a time** (memory safety) and keeps every main-thread step short; heavy work runs in **one** Web Worker (`import.worker.ts`). **No DOM polyfills in the worker** (no `linkedom`, `xmldom` or similar).
  - **Worker (no DOM):** magic-byte detection, streaming SHA-256, `.cbr` → `.cbz`, `.cbz` metadata and cover, and **every OPFS write** (file and cover, via `FileStore.put`).
  - **Main thread:** EPUB metadata + cover with foliate-js (its parser needs `DOMParser`, which workers lack); PDF metadata + page-1 thumbnail with `pdfjs-dist` (it parses in its own worker); dedup lookup, grouping and all Dexie writes through the repos (03). The EPUB/PDF cover `Blob` is sent to the worker, which writes it.
- **Format detection by magic bytes**, never by extension: ZIP (`PK\x03\x04`) → `epub` if it contains `mimetype` = `application/epub+zip`, else `cbz`; `Rar!` → `cbr`; `%PDF` → `pdf`; anything else → error "Formato não suportado".
- **Dedup first, before any conversion:** `sourceSha256` of the picked file, computed in streaming in the worker with **`hash-wasm`** (`createSHA256()` → `init()` / `update(chunk)` per chunk of `file.stream()` / `digest('hex')`) — constant memory, unlike `crypto.subtle.digest`, which needs the whole file in one `ArrayBuffer`. If a non-deleted `WorkFile` has the same `sourceSha256` → `Já está na biblioteca`, nothing converted or written. For `cbz`, `epub` and `pdf`, `sha256 = sourceSha256`.
- **`.cbr` → `.cbz`:** extract with `libarchive.js` (WASM). It spawns its own worker per `Archive.open`; call it from the import worker (nested dedicated workers work in all supported browsers) and set `workerUrl` from the package's `dist/worker-bundle.js` imported with Vite `?url`. Re-pack with `zip.js`: `level: 0` (STORE, no recompression), `useWebWorkers: false` (nothing to compress; avoids spawning more workers), image entries added in natural order with `keepOrder: true`. **Byte-for-byte determinism is not required** — dedup uses `sourceSha256`. `sha256` = streaming hash of the packed file. Encrypted or corrupt RAR → error with a clear message.
- **Metadata**
  - `cbz` (worker): image entries filtered (`jpg/jpeg/png/webp/avif/gif`, ignore `__MACOSX/`, dotfiles) and **natural-sorted** (`page2` before `page10`); `pageCount`; `ComicInfo.xml` parsed with `fast-xml-parser` → `Series`, `Number`, `Volume`, `Title`, `Writer`, `Summary`, `Genre`, `Year`, `Manga` (`Yes`/`YesAndRightToLeft` → kind `manga`, `No` → `comic`, missing → the batch selector above).
  - `epub` (main thread): foliate-js EPUB parser over a zip.js loader on the `File` (random access: reads `container.xml`, the OPF and the cover only) → title, authors, description, cover and series (`belongs-to-collection` or `calibre:series`, EPUB 2 and 3). Kind `book`.
  - `pdf` (main thread): `getDocument` from the `File` → `numPages`, title/author from `getMetadata()`, page 1 rendered at thumbnail scale; `await loadingTask.destroy()` after each file. Kind `document`.
- **Cover thumbnail** for **every file**: first page (cbz), EPUB cover image, PDF page 1 → ~400 px wide via `createImageBitmap` + `OffscreenCanvas.convertToBlob({ type: 'image/webp' })`; if the returned blob is not `image/webp` (Safari cannot encode WebP), encode `image/jpeg` at quality 0.85 instead. Saved as `covers/<workFileId>`. Fallback: no thumbnail (`coverKey: null`) and the UI shows a placeholder with the title initials. `Work.coverKey` = the cover of its first file by `compareWorkFiles` (03); importing a file that becomes the first (e.g. Vol. 1 after Vol. 3) re-points it.
- **Grouping (decided rules — do not add heuristics):**
  1. `seriesKey` = series name normalized (trim, collapse spaces, lowercase, strip accents) from ComicInfo `Series` or EPUB series.
  2. If a non-deleted `Work` with the same `seriesKey` exists → add the file to it, and **fill only empty work fields** (authors, description, genres, year); never overwrite what is already there. Else create a `Work` with that series as title.
  3. No series metadata → new standalone `Work` (`seriesKey: null`), title = metadata title or file name **without extension**, underscores → spaces.
- **Label, title and order:** `label = formatFileLabel(...)`, `title` = metadata title, `sortIndex` by the rule in 03.
- **Write order per file (decided):** 1. file in OPFS → 2. cover in OPFS → 3. one Dexie transaction (`Work`/`WorkFile`). If step 1 or 2 fails, delete whatever was written and skip step 3. If step 3 fails, delete both blobs.
- **`QuotaExceededError`** in step 1 or 2: the item shows `Erro: Espaço insuficiente no dispositivo`, **the remaining queued items become `Cancelado`**, and files imported earlier stay intact.
- Ask for persistent storage (`navigator.storage.persist()`) before the first import.

## Out of scope
WebP recompression of pages (Phase 4). File-name parsing for grouping. Folder import. Editing metadata (06).

## Contract
Worker messages (`apps/web/src/features/import/messages.ts`):
```ts
// main → worker
{ type: 'inspect'; fileId: string; file: File }                       // detect format + sourceSha256
{ type: 'store'; fileId: string; workFileId: string; file: File;
  format: FileFormat | 'cbr'; cover: Blob | null }                     // cover given for epub/pdf; extracted by the worker for cbz/cbr
// worker → main
{ type: 'progress'; fileId: string; state: ImportState; percent?: number }
{ type: 'inspected'; fileId: string; format: FileFormat | 'cbr'; sourceSha256: string }
{ type: 'stored'; fileId: string; storageKey: string; coverKey: string | null; sha256: string;
  sizeBytes: number; pageCount: number | null; comicInfo: ComicInfo | null }
{ type: 'error'; fileId: string; reason: 'unsupported' | 'corrupt' | 'encrypted' | 'quota' | 'unknown'; message: string } // message in PT-BR
```
`Já está na biblioteca`, `Concluído` and `Cancelado` are decided by the coordinator, not by the worker.

## Files / ownership
`apps/web/src/features/import/*` (screen, `import-queue.ts`, `import.worker.ts`, `messages.ts`, format adapters: `cbz.ts`, `cbr.ts`, `epub.ts`, `pdf.ts`, `grouping.ts`, `cover.ts`), `scripts/make-large-fixture.ts`.

## Acceptance criteria
- [ ] Each of the 4 formats imports from the fixtures and appears as a `Work` + `WorkFile` with cover.
- [ ] A `.cbr` ends up stored as a valid `.cbz` (`format: 'cbz'`, `originalFormat: 'cbr'`) with the same pages in the same order.
- [ ] Re-importing a `.cbr` already in the library shows `Já está na biblioteca` **without calling libarchive.js** (spy in the test).
- [ ] Renaming a `.pdf` to `.cbz` is still detected as PDF.
- [ ] Two volumes with the same ComicInfo `Series` end up in one `Work`; a file without series becomes its own `Work`.
- [ ] Importing Vol. 1 after Vol. 3 of the same series makes Vol. 1's cover the work cover; existing work fields are not overwritten.
- [ ] With the selector on `Mangá`, a `.cbz` without `ComicInfo.xml` becomes kind `manga`; an EPUB in the same batch stays `book`.
- [ ] Importing the same file twice shows `Já está na biblioteca` and writes nothing.
- [ ] A `QuotaExceededError` (simulated with a `FileStore` double) leaves no partial blob and no Dexie row for that file, marks the remaining items `Cancelado` and keeps earlier imports.
- [ ] The UI stays responsive (no long task > 200 ms on the main thread) while importing a 200 MB file — proven with a documented measurement (DevTools Performance trace or a `PerformanceObserver('longtask')` log) in the feature report, not with a timing assert in CI.
- [ ] Titles never contain the file extension.

## Tests
Fixtures in `apps/web/src/features/import/__fixtures__/` — **self-made or public-domain only** (e.g. tiny generated images zipped as cbz/cbr with and without ComicInfo, a Standard Ebooks / Project Gutenberg EPUB, a generated PDF). Large files are never committed: `pnpm fixtures:large` (`scripts/make-large-fixture.ts`) generates a ~200 MB `.cbz` of synthetic images into a git-ignored folder for the performance checks of 04 and 07.

Unit tests: magic-byte detection, natural sort, streaming hash equals a one-shot hash, series normalization, grouping and fill-missing rules, batch kind selector, write order and rollback (FileStore double). Integration: worker pipeline per format against the in-memory `FileStore`.

## Design
`docs/design/phase-1/feat-04-*` (import screen) when available. `docs/design/DESIGN.md` wins over any image.


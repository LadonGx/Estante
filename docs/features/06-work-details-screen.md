# 06 — Work details screen

**Phase:** 1 · **Status:** planned
**Depends on:** 05

## Goal
The user sees everything about one work, starts or continues reading in one click, manages its files and fixes wrong grouping by hand.

## Scope
- Route `/obra/:workId`.
- **Hero:** blurred, darkened cover as banner fading into `--bg`; floating cover; kind badge, year; title, authors; CTA pill driven by `resolveCurrentWorkFile` (03): **`▶ Começar a ler`** (`start` → first file), **`▶ Continuar · <label>`** (`continue` → that file at its saved locator) or **`↻ Ler novamente`** (`reread` → first file from the start); icon buttons: reader settings for this work (same panel as the readers), categories.
- **Two columns ≥ 1024px (70/30), stacked below:**
  - Left: synopsis card with `Mostrar mais` (no inner scroll); **file list** titled `Capítulos` / `Volumes` (by majority of labels) or `Arquivos`; filters `Todos` / `Não lidos`; sort ↑↓; each row: label, metadata `title` as a second line when present, progress, read state — **completed rows dimmed**; row menu: Marcar como lido/não lido (`progressRepo.markRead` / `markUnread`), Detalhes técnicos (file name, format, original format, size, pages), Excluir arquivo.
  - Right: metadata card (kind, authors, year, genres, number of files, total size).
- **Edit work:** title, kind, description. Changing the kind changes the effective reading direction (`effectiveDirection`, 03) unless the user already picked a direction explicitly for this work in the reader settings.
- **Fix grouping (decided):**
  - **"Mover para obra…"**: select one or more files → pick an existing work (searchable) → files move; files without `number`/`volume` get a new `sortIndex` in the target (03); both works' `coverKey` are re-pointed; an empty source work is soft-deleted.
  - **"Separar"**: select files → they move to a new standalone work (title from first file label).
- **Delete work:** confirm dialog; `workRepo.softDeleteWork` (03) soft-deletes work, files, progress, settings and category links in one Dexie transaction, **then** deletes blobs and covers from `FileStore`.
- **Delete the last file** of a work: the work is soft-deleted too (03); the screen navigates to `/` with the toast "Obra removida".
- **Missing work:** `/obra/:workId` for an unknown or deleted id shows "Obra não encontrada ou removida" with a "Voltar para a Biblioteca" button — no crash, no endless loading.

## Out of scope
Trackers, ratings, volumes carousel, EPUB "Sumário" tab (TOC lives in the reader), any group UI.

## Files / ownership
`apps/web/src/features/work/*`.

## Acceptance criteria
- [ ] CTA label and target follow the rule above for: no progress, one file in progress, two files in progress (latest read wins), files marked read by hand, all completed (`Ler novamente` reopens the first file from the start).
- [ ] Changing kind from HQ to Mangá flips the effective direction to RTL when no explicit direction was saved, and does not when one was.
- [ ] Deleting the last file removes the work and returns to `/`; a missing `/obra/:id` shows the not-found state.
- [ ] Moving files between works keeps their progress and updates both works' unread counts.
- [ ] "Separar" creates exactly one new work with the selected files.
- [ ] Deleting a work frees its space in `FileStore` (`usage()` drops).
- [ ] No file extension shown outside "Detalhes técnicos".

## Tests
CTA labels from `resolveCurrentWorkFile`, kind → direction, move/split operations (progress preserved, `sortIndex` and covers updated, empty work removed), delete cascade and last-file deletion, not-found state.

## Design
`docs/design/phase-1/feat-06-work-details.png` when available (without trackers/ratings). `DESIGN.md` wins over any image.


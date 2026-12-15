# 10 — History, "Novos" and exact resume

**Phase:** 1 · **Status:** planned
**Depends on:** 07, 08, 09

## Goal
The user finds what they read recently and what they imported recently, and gets back to the exact spot in one click.

## Scope
- **`/historico`:** one row per work with `lastReadAt !== null && hiddenFromHistoryAt === null`, ordered by **`Work.lastReadAt`** desc (never by `updatedAt`: marking 50 old chapters as read must not flood the list), grouped by day (Hoje, Ontem, dates). Row: cover, title, label of the file with the latest `Progress.lastReadAt`, its progress, relative time; click → `/ler/<that file>`. Action "Remover do histórico" calls `workRepo.hideFromHistory(workId)` (03); the next reading session brings it back — progress is kept. This feature never writes `Progress`.
- **`/novos`:** files ordered by `importedAt` desc, grouped by day; click → work details.
- **Resume is the same everywhere by construction:** every entry point (Library, Work details, History) navigates to `/ler/:workFileId`, and the readers (07–09) restore the saved locator. Which file to open comes from `resolveCurrentWorkFile` (03). No extra resume helper.

## Out of scope
Reading statistics, streaks.

## Files / ownership
`apps/web/src/features/history/*`, `apps/web/src/features/new/*`.

## Acceptance criteria
- [ ] For each format (cbz, epub, pdf) the history entry reopens at the exact saved position of a file not yet finished.
- [ ] Marking files as read or unread by hand does not move a work up in the history.
- [ ] Hiding a work from history keeps its progress and it returns after the next read.
- [ ] `Novos` lists newly imported files immediately.

## Tests
Ordering by `Work.lastReadAt` and day grouping, manual marks do not reorder, hide/unhide rule.

## Design
`docs/design/phase-1/feat-10-history.png` when available. `DESIGN.md` wins over any image.


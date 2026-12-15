# 05 — Library screen

**Phase:** 1 · **Status:** planned
**Depends on:** 03, 04

## Goal
The home screen shows the user's whole library, lets them jump back into what they are reading and filter by kind, status or their own categories.

## Scope
- Route `/`. Live data via Dexie `useLiveQuery` (through the repos).
- **"Continuar lendo"** strip: works where `isInProgressWork` (03) is true, ordered by `Work.lastReadAt` desc (max 10, horizontal scroll). The file shown is `resolveCurrentWorkFile` (03). Card: cover, title, that file's label, its progress bar (`--accent`), play button → `/ler/<workFileId>` (the reader restores the saved locator). A work whose files were only marked as read by hand is not listed (`lastReadAt` stays null). Hidden when empty or when `showContinueReading` is off.
- **Tabs:** `Todos`, `Lendo` (same rule as "Continuar lendo": `isInProgressWork`), `Mangás`, `HQs`, `Livros`, `PDFs`, `Concluídos` (all files completed), then custom categories. The top bar `Ler ▾` menu selects the matching kind tab.
- **Custom categories:** create, rename, reorder, delete (soft) from a "Gerenciar categorias" dialog; a work can be in several categories (assigned from the card menu and in 06).
- **Grid:** covers in real aspect ratio, title below (no extension).
  - Works with **2+ active files**: violet **unread badge** (top-right) = number of files not completed, hidden when 0.
  - Works with **1 file** (books, PDFs, single volumes): **never** an unread badge; a neutral dark pill with `year` when known, and a thin `--accent` progress bar at the bottom of the cover while in progress.
  - Card menu: Abrir, Categorias…, Marcar tudo como lido/não lido (`progressRepo.markRead` / `markUnread`, 03), Excluir (confirm).
- **Density:** Confortável / Compacta / Lista, persisted in `AppSettings`.
- **Search:** the top bar search filters the current tab by title (accent-insensitive, client-side). The term lives in the URL (`/?q=<term>`). Searching from any other route navigates to `/?q=<term>` and keeps focus in the top bar input.
- **Sort:** Título (A–Z), Último lido, Adicionado recentemente.
- **Empty state:** "Sua estante está vazia" + button to `/importar`.
- Bottom nav on mobile (from 02).

## Out of scope
Genre pills strip, ratings, trackers, any group or login UI.

## Contract
Query helpers in `apps/web/src/features/library/queries.ts`: `useContinueReading()`, `useLibrary({ tab, search, sort })` — reused by 10.

## Files / ownership
`apps/web/src/features/library/*`, `apps/web/src/features/categories/*`.

## Acceptance criteria
- [ ] Newly imported works appear without reload.
- [ ] Each tab shows exactly the works its rule defines (covered by tests with seeded data).
- [ ] Marking chapter 3 of a work as read by hand keeps the work in "Continuar lendo" pointing to chapter 4 and does not change its position in the strip.
- [ ] Single-file works never show an unread badge.
- [ ] Searching from `/historico` lands on `/?q=<term>` with the results filtered.
- [ ] A work can belong to 2+ categories and appears under each.
- [ ] Continue-reading card opens the reader at the saved locator.
- [ ] Density and sort survive reload.
- [ ] 1,000 works scroll smoothly (virtualize the grid if needed).

## Tests
Tab rules, unread count (multi-file only), "Continuar lendo" eligibility and order, search normalization and `?q=`, category N:N, with seeded `fake-indexeddb`.

## Design
`docs/design/phase-1/feat-05-library.png`, `feat-05-library-empty.png` and `feat-05-library-mobile.png` when available. `DESIGN.md` wins over any image.


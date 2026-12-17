# 05 — Library screen

**Phase:** 1 · **Status:** done
**Depends on:** 03, 04

## Goal
The home screen shows the user's whole library, lets them jump back into what they are reading and filter by kind, status or their own categories.

## Scope
- Route `/`, replacing the placeholder from 02. Live data through a repo-level hook (see Contract) — **no `dexie` or `dexie-react-hooks` import outside `apps/web/src/data/repos/`** (enforced by `data/dexie-boundary.test.ts`).
- **URL state (decided).** The library state lives in two independent query params:
  - `aba` — the active tab: absent = `Todos`; `lendo`, `manga`, `comic`, `book`, `document`, `concluidos`, or a category `id` (UUID v7, so it never collides with the fixed values). `Ler ▾` (02) navigates to `/?aba=<kind>` (change `libraryKindPath` in `routes.ts`; the old `tipo` param is dropped).
  - `q` — the search term.
  - Clicking a tab pushes a history entry and **keeps `q`**; choosing `Todos` removes `aba`. An unknown `aba` (or a deleted category) falls back to `Todos` and removes `aba` with `replace`. The `Biblioteca` link and the logo go to `/` (clears both).
- **"Continuar lendo"** strip, above the tabs: works where `isInProgressWork` (03) is true, ordered by `Work.lastReadAt` desc (max 10, horizontal scroll). The file shown is `resolveCurrentWorkFile` (03). Card: cover, title, that file's label, its progress bar (`--accent`), play button → `/ler/<workFileId>` (the reader restores the saved locator). A work whose files were only marked as read by hand is not listed. Shown on every tab; **hidden while `q` is not empty**, when the list is empty, or when `showContinueReading` is off.
- **Tabs:** `Todos`, `Lendo` (`isInProgressWork`), `Mangás`, `HQs`, `Livros`, `PDFs`, `Concluídos` (every active file completed), then custom categories ordered by `Category.sortIndex`.
- **Grid:**
  - Clicking a card (cover or title) opens `/obra/:workId`. The card menu button is a sibling of that link, never nested inside it.
  - **Covers:** fixed **2:3 frame** on `--surface` with `object-fit: contain`, so every cover keeps its real aspect ratio (`DESIGN.md`): a 5:7 cover gets thin bands, nothing is cropped or stretched. The fixed frame keeps row heights constant for virtualization. Title below, no extension, max 2 lines.
  - Works with **2+ active files**: violet **unread badge** (top-right) = number of files not completed, hidden when 0.
  - Works with **1 file**: **never** an unread badge; a neutral dark pill with `year` when known, and a thin `--accent` progress bar at the bottom of the cover while in progress.
  - **Card menu (`⋮`):** `Abrir` · `Categorias…` · read toggle · `Excluir`.
    - Read toggle: 2+ files → `Marcar tudo como lido` while any file is not completed, otherwise `Marcar tudo como não lido`; 1 file → `Marcar como lido` / `Marcar como não lido`. Calls `progressRepo.markRead` / `markUnread` (03) with every active file of the work.
    - `Categorias…` opens a dialog with one checkbox per category → `workCategoryRepo.setCategoriesForWork`.
    - `Excluir` opens a confirm dialog ("Excluir “<título>”? Os arquivos serão apagados deste aparelho.") → `workRepo.softDeleteWork` (03).
- **Virtualization (decided):** the grid and the list use **`@tanstack/react-virtual`** (`useWindowVirtualizer`, page scroll — no inner scroll container). Rows are virtualized; the number of columns comes from the container width and the density. The "Continuar lendo" strip (max 10) is not virtualized.
- **Density:** `Confortável` / `Compacta` / `Lista` toggle in the library toolbar, persisted in `AppSettings.gridDensity`.
- **Sort** (toolbar), persisted in `AppSettings.librarySort`, default `Título (A–Z)`:
  - `title` — `Work.sortTitle` asc.
  - `lastRead` — `Work.lastReadAt` desc, nulls last; ties by `sortTitle` asc.
  - `added` — `Work.createdAt` desc; ties by `sortTitle` asc. (New chapters of an existing series do not move it; those show up in `Novos`, 10.)
- **Search:** filters the current tab by title, accent- and case-insensitive (`toSortTitle` from `@estante/shared` on both sides, then `includes`), client-side.
  - On `/`, typing updates `q` with `setSearchParams(..., { replace: true })`, keeping `aba`. Clearing the field removes `q`. The input shows the current `q`.
  - On any other route, pressing **Enter** navigates to `/?q=<term>` (tab `Todos`). The search field lives in the persistent app shell, so it keeps focus. Typing without Enter does not navigate.
- **Empty states:**
  - No active work at all → `"Sua estante está vazia"` + button `Importar arquivos` → `/importar` (strip and tabs hidden).
  - Tab or search with no result → `"Nenhuma obra encontrada"`; when `q` is set, a `Limpar busca` button removes `q`. No import button here.
- **"Gerenciar categorias" dialog** (button at the end of the tab row):
  - Create and rename: name trimmed, 1–40 characters, unique among active categories **case- and accent-insensitive** (`toSortTitle`), and not equal to a fixed tab name (`Todos`, `Lendo`, `Mangás`, `HQs`, `Livros`, `PDFs`, `Concluídos`). Invalid → inline message, nothing written. The repository enforces the same rule (UI and repo cannot drift).
  - Reorder with `↑` / `↓` buttons per row (keyboard accessible). **No drag-and-drop library.**
  - Delete: confirm ("Excluir a categoria “<nome>”? As obras continuam na biblioteca.") → soft-deletes the category and its links. If it was the active tab, the URL falls back to `Todos`.
- Bottom nav on mobile (from 02).

## Out of scope
Genre pills strip, ratings, trackers, any group or login UI, drag-and-drop, editing work metadata (06), bulk selection in the grid.

## Contract
**Data layer additions (owned by this feature):**
```ts
// packages/shared/src/schemas/app-settings.ts
librarySort: z.enum(['title', 'lastRead', 'added']).default('title')
// apps/web/src/data/app-settings-init.ts: createIfMissing passes librarySort: 'title'; when the
// existing row has no librarySort (created before this feature), backfill it with
// appSettingsRepo.update({ librarySort: 'title' }). No Dexie version bump (no index changes).

// apps/web/src/data/repos/category-repo.ts
categoryRepo.listOrdered(): Promise<Category[]>;                 // active, by sortIndex asc
categoryRepo.create(name: string): Promise<Category>;            // sortIndex = max + 1 (or 0)
categoryRepo.rename(id: string, name: string): Promise<Category>;
categoryRepo.reorder(categoryIds: string[]): Promise<void>;      // sortIndex = position, one transaction
categoryRepo.softDelete(id: string): Promise<void>;              // + soft-deletes its WorkCategory links, one transaction
// create/rename throw CategoryNameError { reason: 'empty' | 'too-long' | 'duplicate' | 'reserved' }
export function validateCategoryName(name, existing: Category[], ignoreId?): CategoryNameError['reason'] | null; // shared by UI and repo

// apps/web/src/data/repos/work-category-repo.ts
workCategoryRepo.setCategoriesForWork(workId: string, categoryIds: string[]): Promise<void>;
// One transaction. For each wanted category: revive the existing link if one exists (also when
// soft-deleted: deletedAt = null, updatedAt = now — same pattern as progress-repo) or create it.
// Active links not wanted are soft-deleted. Never call table.add for a pair that already has a
// row: the unique index &[workId+categoryId] throws ConstraintError.

// apps/web/src/data/repos/library-repo.ts
export interface LibrarySnapshot {
  works: Work[]; files: WorkFile[]; progress: Progress[];       // active rows only
  categories: Category[]; links: WorkCategory[];                 // active, categories by sortIndex
}
export function loadLibrarySnapshot(): Promise<LibrarySnapshot>;
export function useLibrarySnapshot(): LibrarySnapshot | undefined; // useLiveQuery over loadLibrarySnapshot
```

**UI contract** (`apps/web/src/features/library/queries.ts` — pure functions, no Dexie):
```ts
export type LibraryTab =
  | { type: 'all' } | { type: 'reading' } | { type: 'completed' }
  | { type: 'kind'; kind: WorkKind } | { type: 'category'; categoryId: string };
export type LibrarySort = 'title' | 'lastRead' | 'added';
export interface LibraryEntry {
  work: Work;
  fileCount: number;                 // active files
  unreadCount: number;               // active files not completed
  current: CurrentWorkFileResult<WorkFile>; // resolveCurrentWorkFile (03)
  currentFraction: number;           // Progress.fraction of current.file, 0 without progress
  categoryIds: string[];
}
export function buildLibraryEntries(snapshot: LibrarySnapshot): LibraryEntry[];
export function selectLibrary(entries: LibraryEntry[], opts: { tab: LibraryTab; search: string; sort: LibrarySort }): LibraryEntry[];
export function selectContinueReading(entries: LibraryEntry[]): LibraryEntry[]; // isInProgressWork, lastReadAt desc, max 10
export function parseLibraryTab(aba: string | null, categories: Category[]): LibraryTab; // unknown → all
```

**Cover component — reused by 06 and 10:** `apps/web/src/features/covers/work-cover.tsx`
```ts
<WorkCover coverKey={string | null} title={string} size?: 'sm' | 'md' | 'lg' />
```
- Loads only when near the viewport (`IntersectionObserver`, `rootMargin` ~1 viewport) through `getFileStore().get(coverKey)` → `URL.createObjectURL`.
- One shared cache `Map<coverKey, { url, refs }>` (`use-cover-url.ts`): mounting increments `refs`, unmounting decrements, and the URL is revoked when `refs` reaches 0. No LRU.
- `coverKey === null` or a failed read → placeholder with the title's initials on `--elevated`. `<img decoding="async" alt="">` (the title is already next to it).

**Menu primitive extension** (`apps/web/src/ui/menu.tsx`, backward compatible): optional `triggerIcon?: ReactNode` — when set, the trigger is icon-only with `aria-label={label}` and no chevron; optional `MenuItem.danger?: boolean` → destructive style. Existing usages (`Ler ▾`) unchanged.

**Dev-only seed:** `apps/web/src/features/library/dev-seed.ts` exposes `window.__estanteSeed(count)` only when `import.meta.env.DEV`, creating `count` synthetic works with one `WorkFile` each through the repos (no blobs, `coverKey: null`). Used for the 1,000-works measurement. Never in production builds.

## Files / ownership
- `apps/web/src/features/library/*` (page, toolbar, tabs, grid, list, cards, strip, empty states, `queries.ts`, `dev-seed.ts`)
- `apps/web/src/features/categories/*` (manage dialog, work categories dialog)
- `apps/web/src/features/covers/*` (`work-cover.tsx`, `use-cover-url.ts`)
- `apps/web/src/app/router.tsx` (route `/` → the new page); delete `apps/web/src/app/pages/library-page.tsx`
- `apps/web/src/app/routes.ts` + `routes.test.tsx` (`libraryKindPath` → `/?aba=<kind>`)
- `apps/web/src/app/search-field.tsx` (+ `.module.css`, + test) — behavior above; `top-bar.tsx`, `sidebar.tsx` and `mobile-header.tsx` keep rendering it unchanged
- `apps/web/src/ui/menu.tsx` (+ `.module.css`, `menu.test.tsx`)
- `apps/web/src/constants/labels.ts` (new labels only)
- `packages/shared/src/schemas/app-settings.ts` (+ test), `apps/web/src/data/app-settings-init.ts` (+ test)
- `apps/web/src/data/repos/category-repo.ts`, `work-category-repo.ts`, new `library-repo.ts`, `index.ts` (+ tests)
- `apps/web/package.json` + `pnpm-lock.yaml` (add `@tanstack/react-virtual`, nothing else)

## Acceptance criteria
- [x] Newly imported works appear without reload.
- [x] Each tab shows exactly the works its rule defines (tests with seeded data).
- [x] `Ler ▾ → Mangás` opens `/?aba=manga` with that tab active; reload keeps it; an unknown `aba` shows `Todos`.
- [x] Typing on `/?aba=manga` produces `/?aba=manga&q=<term>` without new history entries; switching tabs keeps `q`.
- [x] Searching from `/historico` (Enter) lands on `/?q=<term>` with the results filtered and focus still in the field.
- [x] Marking chapter 3 of a work as read by hand keeps the work in "Continuar lendo" pointing to chapter 4 and does not change its position in the strip; the strip is hidden while `q` is set.
- [x] Single-file works never show an unread badge; the card menu shows the read-toggle label for the work's state.
- [x] A work can belong to 2+ categories and appears under each; removing it from a category and adding it back works (no `ConstraintError`).
- [x] Deleting a category keeps its works and removes their links; if it was the active tab, the URL falls back to `Todos`.
- [x] Duplicate (`mangá` vs `Manga`), empty or reserved category names are rejected in the UI and by the repository.
- [x] Density and sort survive reload (`AppSettings`); an `AppSettings` row created before this feature gets `librarySort: 'title'`.
- [x] Each sort follows its rule, including nulls last and ties by `sortTitle` (tests).
- [x] Clicking a card opens `/obra/:workId`; the continue-reading play button opens `/ler/:workFileId`.
- [x] Empty library and "no result" show their distinct states.
- [x] With 1,000 works (`__estanteSeed(1000)`), scrolling stays smooth and the DOM holds only the visible rows plus overscan — proven by a DevTools Performance trace in the feature report; covers mounted then unmounted have their object URLs revoked (test).
- [x] `data/dexie-boundary.test.ts` still passes.

## Tests
- `queries.ts`: tab rules, unread count (multi-file only), `selectContinueReading` eligibility and order, search normalization, the three sorts, `parseLibraryTab` fallbacks.
- Repos with `fake-indexeddb`: `setCategoriesForWork` (add, remove, re-add), category cascade delete, `reorder`, name validation, `librarySort` backfill.
- `use-cover-url`: ref counting and revoke (mock `URL.createObjectURL` / `revokeObjectURL`).
- `search-field` and library page with a memory router: `aba`/`q` sync, Enter navigation from another route, invalid `aba`.
- `menu`: icon trigger and danger item; existing tests unchanged.

## Design
`docs/design/phase-1/feat-05-library.png`, `feat-05-library-empty.png` and `feat-05-library-mobile.png` when available. `DESIGN.md` wins over any image.

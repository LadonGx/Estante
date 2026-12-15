# 07 — Visual reader (`.cbz`)

**Phase:** 1 · **Status:** planned
**Depends on:** 03, 06

## Goal
Comics and manga open instantly and read comfortably in single-page or long-strip mode, in either direction, with settings remembered per work and progress saved automatically.

## Scope
- Route `/ler/:workFileId` dispatches by `format`; this feature handles `cbz`. An unknown or deleted id shows "Arquivo não encontrado ou removido" with a "Voltar para a Biblioteca" button (`/`) — no crash, no endless loading.
- Open the `File` from `FileStore` with **`zip.js` `BlobReader`** (random access; never load the whole archive into memory). Page list = image entries, natural-sorted (same helper as 04).
- **Single page:** fit `screen` or `width`; preload next 2 and previous 1 pages; revoke object URLs that leave the window.
- **Long strip:** vertical, virtualized; decode only pages within ~2 screens of the viewport; progress = page at the viewport center.
- **Direction:** `effectiveDirection(settings, work.kind)` (03); `rtl` / `ltr` mirrors tap zones, arrow keys, swipe and the page slider. Picking a direction in the panel saves it explicitly; changing other settings keeps `direction: null`.
- **Input:** tap zones (left third / center toggles HUD / right third), swipe on touch, keyboard ←/→, Space, PageUp/PageDown, Home/End, Esc (back to work).
- **HUD (retractable):** top — back, work title, file label, settings; bottom — page slider, `página X / Y` (JetBrains Mono), previous/next file buttons.
- **Settings panel** (also opened from 06): mode, direction, background (`default` / `oled` / `white`), fit. Saved to `ReaderSettings` **per work**; defaults from 03.
- **Progress:** only through `progressRepo.recordReadingSession` (03) — never write `Progress` or `Work` directly. Locator `{ type: 'cbz', pageIndex, total }`, debounced (~1 s) and flushed on leave; `reachedEnd: true` when the last page is shown (the next open of that file starts over). Opening with `locator === null` starts at page 0. The HUD shows pages 1-based.
- **End of file:** overlay "Próximo: <label>" → opens the next file by `sortIndex`; on the last file, "Você terminou esta obra".
- `--reader-bg` background; no global navigation.

## Out of scope
Double page, crop borders, warm filter, zoom/pan gestures beyond the browser default (Phase 5).

## Files / ownership
`apps/web/src/features/reader/visual/*`, `apps/web/src/features/reader/reader-route.tsx` (dispatcher), `apps/web/src/features/reader/settings-panel/*` (shared with 08 for the text section).

## Acceptance criteria
- [ ] A 200 MB `.cbz` (from `pnpm fixtures:large`, 04) shows its first page in < 2 s on a mid-range desktop — proven with a documented measurement in the feature report, not a CI timing assert.
- [ ] Memory stays bounded in long strip over 300 pages (no growth proportional to pages read) — DevTools memory snapshot or trace in the report.
- [ ] Switching RTL/LTR flips taps, keys, swipe and slider.
- [ ] Settings changed in one work do not affect another work.
- [ ] Closing and reopening returns to the exact page (after reaching the last page, it reopens at the first).
- [ ] A missing `/ler/:id` shows the not-found state.
- [ ] Next-file overlay works across a 3-file work.

## Tests
Natural sort reuse, direction mapping (input → page delta) with explicit and `null` direction, progress debounce/flush through `recordReadingSession` (mocked repo), `reachedEnd`, next-file resolution by `compareWorkFiles`, not-found state.

## Design
`docs/design/phase-1/feat-07-reader-visual-hud.png`, `feat-07-reader-visual-settings.png`, `feat-07-reader-visual-longstrip.png` and `feat-07-reader-visual-mobile.png` when available. `DESIGN.md` wins over any image.


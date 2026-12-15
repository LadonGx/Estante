# 08 — EPUB reader

**Phase:** 1 · **Status:** planned
**Depends on:** 07 (route dispatcher + settings panel)

## Goal
Books read like a good e-reader: paginated, themeable, with a table of contents and exact resume.

## Scope
- Engine: **foliate-js** (`<foliate-view>`). It is not published on npm: **vendor it at a pinned commit** into `apps/web/src/vendor/foliate-js/`, keep its license file, and record the commit hash in a `VENDORED.md`.
- Paginated layout; tap zones and ←/→ keys; HUD with back, title, chapter name, settings, TOC button, progress `%`.
- **`Aa` menu:** theme `paper` / `sepia` / `dark` / `oled`, font `serif` (Literata) / `sans` (Plus Jakarta Sans), font size steps, column width 50–72 ch. Saved in `ReaderSettings.text` **per work**. Fonts are the self-hosted ones from 02.
- **TOC drawer** from the book's navigation; current chapter highlighted.
- **Progress:** from the `relocate` event → `progressRepo.recordReadingSession` (03) with `{ type: 'epub', cfi, fraction }`, debounced. `reachedEnd: true` only when the **last page of the last linear spine section** is displayed (relocate `index` = last linear section and `location.next >= location.total` from foliate-js's progress object — confirm the field names against the vendored commit and stop and report if they differ). **Do not** use a global fraction threshold (in a 1,000-page book, `fraction >= 0.995` would complete ~5 pages early). Restore with `goTo(cfi)`; `locator === null` opens at the start.
- EPUB scripts disabled (foliate-js defaults); no network requests from book content.

## Out of scope
Highlights, notes, in-book search, text-to-speech (Phase 5+).

## Files / ownership
`apps/web/src/features/reader/epub/*`, `apps/web/src/vendor/foliate-js/*`.

## Acceptance criteria
- [ ] The public-domain fixture EPUB opens, paginates and navigates by TOC.
- [ ] Theme/font/size/width apply immediately and persist per work.
- [ ] Reopening lands on the same CFI position.
- [ ] Book content cannot run scripts or make network requests.

## Tests
Settings → CSS mapping, progress save/restore with a mocked view, completion rule (last page of last linear section only; a high fraction elsewhere does not complete).

## Design
`docs/design/phase-1/feat-08-reader-epub-aa.png` and `feat-08-reader-epub-toc.png` when available. `DESIGN.md` wins over any image.


# 09 — PDF reader

**Phase:** 1 · **Status:** planned
**Depends on:** 07 (route dispatcher)

## Goal
PDFs open fast, scroll smoothly and remember the page.

## Scope
- Engine: **`pdfjs-dist`** with its worker configured for Vite.
- Open from the `File` in `FileStore` (no full parse up front; render on demand).
- **Continuous vertical scroll**, virtualized: render only pages near the viewport; **text layer** on so text can be selected.
- Zoom: fit width (default), +/−; page jump input; HUD with back, title, `página X / Y`, outline button.
- **Outline drawer** when the PDF has one (`getOutline()`).
- **Progress:** `progressRepo.recordReadingSession` (03) with `{ type: 'pdf', pageNumber, total }` (1-based, as `getPage`), debounced; `reachedEnd: true` on the last page. `locator === null` opens at page 1.

## Out of scope
Dark-mode inversion, annotations, search in PDF, single-page mode (later if needed).

## Files / ownership
`apps/web/src/features/reader/pdf/*`.

## Acceptance criteria
- [ ] A 300-page fixture PDF shows page 1 in < 2 s and scrolls without rendering all pages.
- [ ] Text can be selected and copied.
- [ ] Outline navigates when present; hidden when absent.
- [ ] Reopening returns to the same page.

## Tests
Visible-range calculation, progress save/restore, outline presence handling.

## Design
`docs/design/phase-1/feat-09-reader-pdf.png` when available. `DESIGN.md` wins over any image.


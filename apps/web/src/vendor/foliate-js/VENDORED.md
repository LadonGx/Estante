# foliate-js (vendored)

- Upstream: https://github.com/johnfactotum/foliate-js
- Commit: `78914aef4466eb960965702401634c2cb348e9b1` (2026-05-01)
- License: MIT, see `LICENSE` (kept as shipped).

foliate-js is not published on npm, so it is vendored at a pinned commit (spec 08). Files are
copied unchanged. Not copied: `pdf.js` and `vendor/pdfjs/` (Estante renders PDF with `pdfjs-dist`,
spec 09), `reader.html`, `reader.js`, `ui/`, `tests/`, `rollup/` and the build/lint config.

Note for feature 08: `view.js` still has `await import('./pdf.js')` in its PDF branch; the
reader must not take that branch (Estante opens PDFs with its own reader), or the bundler will
need a stub for that path.

Feature 04 uses `epub.js` (with its dependency `epubcfi.js`) to read EPUB metadata and covers at
import; feature 08 uses `view.js` and the rest for the reader.

To update: copy the same files from a newer commit, update the hash above and re-run the import
and reader tests.

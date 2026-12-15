# 11 — PWA, offline and storage settings

**Phase:** 1 · **Status:** planned
**Depends on:** 01–10

## Goal
Estante installs as an app on desktop and Android Chrome, works with no connection, and the user can see how much space their library uses. Closes Phase 1.

## Scope
- `vite-plugin-pwa`: manifest (`name`/`short_name`: Estante, `theme_color`/`background_color` `#0A0B0F`, standalone display, icons in all required sizes — **placeholder icon** until the real one exists), service worker precaching the app shell, fonts, WASM (`libarchive.js`) and the pdf.js worker.
- Offline: after first load, the whole app and all imported works work with the network off.
- Update flow: toast "Nova versão disponível — atualizar" (no silent reloads while reading).
- **Hosting (decided):** static deploy on **Cloudflare Pages** (Vercel is an equivalent fallback) served at the **domain root `/`** — not GitHub Pages under `/estante/`. Pages serves `index.html` for unknown paths when the build has no `404.html` (SPA routes `/obra/:id`, `/ler/:id` work on reload). Router and service worker still use `import.meta.env.BASE_URL`, never a hard-coded sub-path. Same root `/` as the future Docker/Nginx image and Capacitor.
- **Browser support (decided):** Tier 1 (supported and tested) — Chrome/Edge/Brave desktop (last 2 versions) and Chrome / Android System WebView (Chromium 110+, same engine as the Phase 2 APK). Tier 2 (best-effort, no dedicated testing) — Firefox 115+ and Safari 17.4+. On boot, if `isOpfsAvailable()` (03) is false, show a full-screen notice: "Este navegador (ou a janela anônima) não permite guardar arquivos no aparelho. Use o Chrome, o Edge ou instale o app."
- **E2E smoke (Playwright, Chromium only):** 3 scenarios against a production build (`vite preview`): import the cbz, epub and pdf fixtures → all appear in the library; open each reader; reload with `context.setOffline(true)` and open a work. **No timing asserts.** Script `pnpm e2e`; runs in CI as its own job.
- **Settings additions:** storage used vs quota (`FileStore.usage()`), whether persistent storage was granted (and a button to request it), toggle "Mostrar Continuar lendo", grid density.
- **README** for the repo (the public showcase), with these sections in order: **O que é** · **Screenshots** (Phase 1 screens with self-made or public-domain works only) · **Funcionalidades** · **Stack e arquitetura** (summary of `docs/ARCHITECTURE.md`) · **Como rodar** · **Decisões técnicas** (local-first, split import pipeline, OPFS, AGPL) · **Roadmap** (link to `docs/ROADMAP.md`) · **Licença AGPL-3.0**.

## Out of scope
Android APK (Phase 2), push notifications, background sync.

## Files / ownership
`apps/web/vite.config.ts` (PWA plugin), `apps/web/public/*` (icons), `apps/web/src/features/settings/*`, `apps/web/src/app/unsupported-browser.tsx`, `e2e/*`, `playwright.config.ts`, `.github/workflows/ci.yml` (e2e job), `README.md`.

## Acceptance criteria
- [ ] Lighthouse PWA "installable" passes (Lighthouse CLI report on a local production build attached to the feature report); installs on desktop Chrome and Android Chrome.
- [ ] Deployed on Cloudflare Pages at `/`; reloading `/obra/<id>` and `/ler/<id>` works.
- [ ] The unsupported-browser notice appears when OPFS is unavailable (tested with a mocked `isOpfsAvailable`).
- [ ] `pnpm e2e` passes locally and in CI.
- [ ] With the network disabled, reload works and every format opens.
- [ ] A new deploy shows the update toast; accepting reloads into the new version.
- [ ] Settings shows correct usage, changing after an import and after a delete.
- [ ] README complete; screenshots use only self-made or public-domain works.

## Tests
Settings usage display with a mocked `FileStore`; update-toast logic; unsupported-browser notice; Playwright smoke (3 scenarios above).

## Design
`docs/design/phase-1/feat-11-settings.png` when available. `DESIGN.md` wins over any image.


# 02 — App shell + design tokens

**Phase:** 1 · **Status:** planned
**Depends on:** 01

## Goal
The app has its Dark Matte identity, three themes, global navigation and empty routes for every Phase 1 screen, on desktop and mobile widths.

## Scope
- CSS custom properties from `docs/design/DESIGN.md` for **Dark Matte (default), OLED and Light**, switched by a `data-theme` attribute on `<html>`.
- Fonts **self-hosted** via `@fontsource` (Plus Jakarta Sans, Sora, JetBrains Mono, Literata) — no Google Fonts CDN (offline + privacy).
- Styling approach: CSS Modules + the custom properties (no UI kit). Small set of primitives in `apps/web/src/ui/`: `Button`, `IconButton`, `Pill`, `Tabs`, `Dialog`, `Menu`, `Toast`, `ProgressBar`, `EmptyState`.
- React Router routes (PT-BR paths): `/` (Biblioteca), `/novos`, `/historico`, `/importar`, `/obra/:workId`, `/ler/:workFileId`, `/configuracoes`. Placeholder content per route.
- **Top bar** (desktop ≥ 768px): logo "Estante" (→ `/`), links Biblioteca (`/`), `Ler ▾` (Mangás / HQs / Livros / PDFs — filter the library), Novos, Histórico, Importar; right side: search field "Buscar na biblioteca…" (behavior wired in 05) and Settings icon. No "Início" link (it duplicated Biblioteca). No notifications, profile or login.
- **Optional sidebar** layout when the setting is on; **bottom navigation** below 768px.
- Reader routes (`/ler/*`) render **without** any global navigation.
- `/configuracoes` (first version): theme (Dark Matte / OLED / Claro) and sidebar toggle. Persisted in `localStorage` **for now** (moved to Dexie `AppSettings` in 03 — only non-sensitive UI prefs, never tokens).
- **No theme flash on boot:** `index.html` ships `<html lang="pt-BR" data-theme="matte">` plus a tiny synchronous inline script in `<head>`, before the CSS, that applies `localStorage['estante:theme']` (`'matte' | 'oled' | 'light'`) when present. This key holds only the theme name (03 keeps it mirrored from `AppSettings`).
- **UI copy:** PT-BR written directly in components — **no i18n library** in Phase 1. Labels and error messages reused across features live in `apps/web/src/constants/labels.ts`.
- Accessibility: visible focus ring, `prefers-reduced-motion` respected, keyboard-navigable menus.

## Out of scope
- Real data in any screen. Search behavior. Storage usage in Settings (11).

## Contract
`ThemeName = 'matte' | 'oled' | 'light'`; `useTheme()` hook; route path constants exported from `apps/web/src/app/routes.ts`.

## Files / ownership
`apps/web/src/app/*` (router, layouts), `apps/web/src/ui/*`, `apps/web/src/styles/*`, `apps/web/src/features/settings/*`.

## Acceptance criteria
- [ ] All tokens from `DESIGN.md` exist as CSS variables for the three themes; switching theme in Settings updates the whole app instantly and survives reload **without a flash of the wrong theme**.
- [ ] Top bar on desktop, bottom nav under 768px, sidebar when enabled — no layout shift on route change.
- [ ] `/ler/:id` shows no global navigation.
- [ ] Every interactive element is reachable by keyboard with a visible focus ring.
- [ ] No external font or CSS requests at runtime (check the Network tab).
- [ ] UI text in PT-BR.

## Tests
Theme hook (persist + apply attribute); layout switches by viewport (Testing Library + `matchMedia` mock); reader route has no nav.

## Design
`docs/design/phase-1/feat-05-library.png` (top bar) and `feat-05-library-mobile.png` (bottom nav) when available. Tokens in `DESIGN.md` win.


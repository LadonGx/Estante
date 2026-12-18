# AGENTS.md — rules for AI agents working on this repo

> Single source of truth for every coding agent (Orca, Claude, OpenCode, Codex, Gemini). Read this file first, then only the docs it points to.

## 1. What this is
**Estante** is an open-source (**AGPL-3.0**), **local-first** app to store and read comics, manga and books (`.cbz`, `.cbr`, `.epub`, `.pdf`) on the web (PWA) and Android (APK via Capacitor). It works fully without an account. Logging in unlocks **closed sharing groups** with Bring-Your-Own Storage and, at the very end of the roadmap, personal sync across devices.

## 2. Where to read (in this order)
1. `docs/ROADMAP.md` — current phase and feature order.
2. `docs/features/NN-<name>.md` — **the spec of the feature you were assigned. Implement exactly this.**
3. `docs/ARCHITECTURE.md` — stack, data rules, security baseline, group permissions.
4. `docs/design/DESIGN.md` + `docs/design/phase-N/feat-NN-*` — tokens and mockups (only for UI work). Mockups may be missing: the spec and `DESIGN.md` are enough to build the screen.

`docs/PHASE-1-REVIEW.md` indexes how every Phase 1 planning gap was resolved and in which spec section. This repository is self-contained: everything you need is in it. Never ask for or assume access to notes outside the repo.

Never read the whole repo to "get context". Read the spec, then the files it names.

## 3. Ground rules
- **One feature at a time.** Do not implement anything outside the assigned spec, not even "while I'm here" improvements. Note them in your report instead.
- **Decisions are made in planning, not in code.** If the spec is wrong, ambiguous or conflicts with `ARCHITECTURE.md`, stop and report it. Do not redesign on your own.
- **Security baseline in `ARCHITECTURE.md` is non-negotiable.** Never put secrets in the frontend (every `VITE_*` variable is public), never store tokens in `localStorage`, never send S3 secret keys to a client.
- **Sync-ready data model from day one:** client-generated UUID v7 ids, `updatedAt` on every record, soft deletes (tombstones), owner per record.
- **Legal hygiene:** no copyrighted works in fixtures, tests, screenshots or mockups (use public-domain or self-made files); no scrapers or piracy sources in this repo. The product name is **Estante** only.

## 4. Code conventions
- **TypeScript strict**, no `any` (use `unknown` + narrowing). Files `kebab-case`, React components `PascalCase`.
- Monorepo with **pnpm workspaces**: `apps/web`, `apps/api`, `packages/shared`. Package scope: `@estante/*`.
- Shared **Zod** schemas live in `packages/shared`; validate at the edges.
- Config from `.env` validated with Zod at startup; keep `.env.example` up to date.
- Clean Code / SOLID with common sense — no premature abstraction.
- Code, identifiers and commits in **English**. **User-facing text in Brazilian Portuguese (PT-BR).**
- Tests with **Vitest** (+ Testing Library/jsdom on the web, `fake-indexeddb` for Dexie, an in-memory `FileStore` double). Tests never hit the network; use saved fixtures in `__fixtures__/`. Large fixtures are generated locally (`pnpm fixtures:large`) and never committed. Playwright (Chromium) smoke tests arrive in feature 11.
- ESLint + Prettier. CI (GitHub Actions) runs lint, typecheck and tests.

## 5. Git
- **Conventional Commits** (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`).
- **`docs/` is local planning material** (specs, roadmap, reviews, mockups): it is git-ignored and is **never committed or pushed**. Read it from the working folder; if you work in a git worktree, read it from the main checkout.
- `main` is stable; work on `feat/<feature-name>`.
- **Never add AI attribution lines** (`Co-Authored-By`, `Claude-Session`, etc.) to commit messages.

## 6. Definition of done (every feature)
- All acceptance criteria in the feature spec are met, with evidence (tests, screenshots or steps to reproduce).
- Performance criteria (load time, long tasks, memory, Lighthouse) are proven with a **documented measurement** in the report — DevTools trace, `PerformanceObserver` log or Lighthouse CLI report on a local production build — never with timing asserts in CI.
- `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
- No scope creep; any follow-up ideas listed in the report, not implemented.

# 01 — Monorepo scaffold

**Phase:** 1 · **Status:** done
**Depends on:** —

## Goal
A clean pnpm monorepo where `pnpm dev` opens an empty Estante web app, and lint, typecheck, tests and build run locally and in CI. Nothing user-facing beyond a placeholder page.

## Scope
- Git repo initialized on `main` (Guilherme creates `LadonGx/estante` on GitHub and adds the remote).
- Root: `pnpm-workspace.yaml` (`apps/*`, `packages/*`), `package.json` with scripts `dev`, `build`, `lint`, `typecheck`, `test`, `format`; `.nvmrc` with the current Node LTS; `packageManager` field pinned.
- `tsconfig.base.json` with `strict: true`, `noUncheckedIndexedAccess: true`; each package extends it.
- `apps/web`: Vite + React + TypeScript. Placeholder page showing "Estante" on `--bg`.
- `packages/shared` (`@estante/shared`): Zod as dependency; exports `newId()` (UUID v7) and a `baseRecordSchema` (`id`, `createdAt`, `updatedAt`, `deletedAt: string | null`, `ownerId: string | null`) — the sync-ready base every local record extends. Consumed by `apps/web` as a workspace package (source exports; no separate build step needed by Vite).
- ESLint (flat config, `typescript-eslint`, `eslint-plugin-react-hooks`) + Prettier.
- Vitest configured for `apps/web` (jsdom + Testing Library) and `packages/shared` (node).
- GitHub Actions CI on push and PR: install with frozen lockfile → lint → typecheck → test → build.
- `LICENSE` with the **official AGPL-3.0 text** (from gnu.org or GitHub's license picker — do not type it from memory); `"license": "AGPL-3.0-only"` in every `package.json`.
- `.gitignore`, `.editorconfig`, `.env.example` (empty with a comment), minimal `README.md` (name, one line, "em desenvolvimento", license). The full README comes at the end of Phase 1.

## Out of scope
- `apps/api` (Phase 3) — keep the folder with `.gitkeep`.
- Any routing, UI components, tokens or data layer.

## Contract
```ts
// packages/shared
export function newId(): string; // UUID v7, time-ordered
export const baseRecordSchema: z.ZodObject<{
  id: z.ZodString; createdAt: z.ZodString; updatedAt: z.ZodString;
  deletedAt: z.ZodNullable<z.ZodString>; ownerId: z.ZodNullable<z.ZodString>;
}>; // ISO 8601 strings
```

## Files / ownership
Root config files, `apps/web/*`, `packages/shared/*`, `.github/workflows/ci.yml`.

## Acceptance criteria
- [x] `pnpm install && pnpm dev` serves the placeholder page.
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` all pass from the root.
- [ ] CI workflow runs the same steps and passes on the first push. _(Workflow mirrors the local steps, which pass; confirm on the first push.)_
- [x] `newId()` returns valid, time-ordered UUID v7 values (tested).
- [x] `baseRecordSchema` accepts a valid record and rejects missing `updatedAt` (tested).
- [x] `LICENSE` is the unmodified AGPL-3.0 text.
- [x] No `any` anywhere; TS strict on.

## Tests
`packages/shared`: `newId` (format + ordering), `baseRecordSchema` (valid/invalid). `apps/web`: placeholder renders "Estante".

## Design
None.

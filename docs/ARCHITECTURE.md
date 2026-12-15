# Architecture — Estante

> Living document. Decisions are summarized here; the details of each Phase 1 rule live in the feature specs (`docs/features/`).

## Decided

**Name:** Estante (repo `LadonGx/estante`, packages `@estante/*`). **License:** AGPL-3.0.

**Local-first.** The app works fully without an account or server: library, metadata, progress and reader settings live on the device. Logging in unlocks groups and, as the **last roadmap stage**, personal library sync across the user's own devices. The local data model is sync-ready from day one: client-generated UUID v7 ids, `updatedAt` on every record, soft deletes (tombstones), owner per record.

| Area | Choice | Notes |
|---|---|---|
| Platforms | Single codebase: React + Vite (`apps/web`) | Ships as PWA first, then wrapped with **Capacitor** to build the Android APK |
| Local data | **Dexie** (IndexedDB) for library, progress and settings | Same layer on web and Android; queries via `useLiveQuery` |
| Local files | `FileStore` interface: OPFS (web) / Capacitor Filesystem (Android) | Mirrors the server-side `StorageProvider` idea. On the web, writes happen only inside a worker (`createSyncAccessHandle`) |
| Frontend libs | React Router; TanStack Query only once the API exists (Phase 3+); Zustand only if needed | |
| Reader engines | `zip.js` (`.cbz`), `foliate-js` (`.epub`), `pdfjs-dist` (`.pdf`), `libarchive.js` (`.cbr` → `.cbz` at import) | |
| Backend | NestJS + Prisma (`apps/api`) | Accounts, groups and (last stage) personal sync; only the API talks to the database |
| Database | PostgreSQL in `docker-compose.yml` | Bound to `127.0.0.1`; no Redis/BullMQ in v1 |
| Shared contracts | Zod schemas in `packages/shared` | |
| Package layout | Only `packages/shared` for now; reader engines and importers live in `apps/web/src/features/*` | Extract to `packages/` only when a second app needs the code |
| File storage | BYO Storage via `StorageProvider` (`LocalDisk` + `S3Compatible`) | Presigned URLs, AES-256-GCM encrypted keys, hard quota guard |
| Import pipeline | Client-side: main-thread coordinator + one Web Worker without DOM (spec 04) | Worker: streaming SHA-256 (`hash-wasm`) of source and stored bytes for dedup, `.cbr` → `.cbz` always (`libarchive.js` + `zip.js` STORE), `.cbz` metadata/cover, OPFS writes. Main thread: EPUB metadata (foliate-js needs `DOMParser`), PDF metadata (pdf.js runs its own worker). EPUB/PDF stored untouched. Optional WebP recompression in Phase 4; AVIF deferred |
| Library model | `Work` (series) 1:N `WorkFile` (chapter/volume) | Grouping: `ComicInfo.xml` `Series` → EPUB series metadata → otherwise one file = one work; manual "Move to work…" / "Split". Progress per file, reader settings per work |
| Hosting (Phase 1) | Static PWA on Cloudflare Pages at the domain root `/` (Vercel as fallback) | No GitHub Pages sub-path; router and service worker use `import.meta.env.BASE_URL` |
| Supported browsers | Tier 1: Chromium desktop (last 2 versions) + Chrome / Android WebView 110+. Tier 2 (best-effort): Firefox 115+, Safari 17.4+ | Without OPFS (some private windows) the app shows an unsupported notice |
| Tests | Vitest + Testing Library + `fake-indexeddb` in CI; Playwright Chromium smoke from feature 11 | Performance is proven by documented measurement, not CI timing asserts |
| UI copy | PT-BR directly in components; shared labels in `apps/web/src/constants/labels.ts` | No i18n library in Phase 1 |
| Auth | Custom, in NestJS | See security baseline below |
| Group roles | Owner / Admin / Member | See permissions below |

## Group permissions

| Action | Owner | Admin | Member |
|---|---|---|---|
| Invite people | ✓ | ✓ | ✗ |
| Remove people | ✓ | ✗ | ✗ |
| Promote/demote admins | ✓ | ✗ | ✗ |
| Upload works | ✓ | ✓ | ✗ |
| Delete works | ✓ (any) | own uploads only | ✗ |
| Configure storage and quota | ✓ | ✗ | ✗ |
| Read and download to device | ✓ | ✓ | ✓ |
| Leave group | transfer ownership or delete group | ✓ | ✓ |

**Group deletion / member exit:** the owner confirms deletion by typing the group name and chooses whether to also delete the files from storage (checked by default). Copies a member already downloaded stay on their device and move to their personal library, marked as coming from a closed group. Access and presigned URL issuance stop immediately. The app does not promise remote deletion of local copies.

## Security baseline

- Passwords hashed with **argon2id**; rate limiting on login/sign-up (`@nestjs/throttler`).
- **Short-lived JWT access token (~15 min) kept in memory only** — never `localStorage`.
- **Rotating refresh token per device**, stored hashed in the database, with **reuse detection** (a replayed refresh token revokes that device's whole token family).
- Web: refresh token in an `httpOnly` + `Secure` + `SameSite=Strict` cookie. Android: Keystore-backed secure storage.
- **No secrets in the frontend bundle** (every `VITE_*` variable is public). S3 keys live only on the server, encrypted with AES-256-GCM; clients only ever get short-lived presigned URLs.
- `helmet`, CORS allowlist. The first user on a server becomes instance admin; "Sign in" asks for the server address first.

## Open

- See open questions per phase in `ROADMAP.md`.

Roadmap and phase scope: see `ROADMAP.md`.

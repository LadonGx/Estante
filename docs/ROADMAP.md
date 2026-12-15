# Roadmap — Estante

> One phase at a time. Each phase ends with something usable. Inside a phase, one feature at a time, tested before the next.

| Phase | Delivers | Backend? | Status |
|---|---|---|---|
| **1. MVP** | Local PWA: import, library, read the 4 formats | No | Specs ready |
| **2. Android** | APK via Capacitor, files in on-device storage | No | — |
| **3. Accounts** | API + Postgres + custom auth (security baseline) | Yes | — |
| **4. Groups** | Groups, invites, permissions, BYO Storage (S3 / LocalDisk), presigned URLs, quota guard, WebP optimization | Yes | — |
| **5. Full reader** | Double page, crop borders, EPUB highlights/notes, group social features | Partial | — |
| **6. External sources** | OPDS (Komga, Kavita, Suwayomi) and trackers | No | — |
| **7. Sync** | Personal library and progress across the user's own devices | Yes | — |

## Phase 1 — MVP (local-first PWA)

**In scope**
- Import `.cbz`, `.cbr` (converted to `.cbz`), `.epub`, `.pdf`, with cover and metadata extraction.
- Library: "Continue reading", categories, titles without file extensions.
- Visual reader: single page, long strip, RTL/LTR, settings saved per work.
- Text reader: EPUB with `foliate-js` (themes, font, table of contents); PDF with `PDF.js`.
- History with exact resume.
- Dark Matte visual identity.

**Out of scope (on purpose)**
- Double page, crop borders, highlights/notes, WebP optimization, anything networked, an i18n library.

**Platform (decided):** static PWA on Cloudflare Pages at `/`. Tier 1 browsers: Chromium desktop and Chrome/WebView on Android; Tier 2 (best-effort): Firefox 115+, Safari 17.4+. See `ARCHITECTURE.md`.

**Feature specs (implement in this order, one at a time)**
1. [01 — Monorepo scaffold](features/01-monorepo-scaffold.md)
2. [02 — App shell + design tokens](features/02-app-shell-design-tokens.md)
3. [03 — Local data layer](features/03-local-data-layer.md)
4. [04 — Import pipeline](features/04-import-pipeline.md)
5. [05 — Library screen](features/05-library-screen.md)
6. [06 — Work details screen](features/06-work-details-screen.md)
7. [07 — Visual reader (.cbz)](features/07-visual-reader.md)
8. [08 — EPUB reader](features/08-epub-reader.md)
9. [09 — PDF reader](features/09-pdf-reader.md)
10. [10 — History, "Novos" and exact resume](features/10-history-and-new.md)
11. [11 — PWA, offline and storage settings](features/11-pwa-offline-settings.md)

**Phase 1 is done when** all 11 specs are done, the app installs as a PWA, and a real library of comics, manga, EPUBs and PDFs can be imported and read offline.

---

## Context for later phases

> Not specs yet. Each phase gets its own `docs/features/NN-*.md` during planning, before any code. Everything below is already decided unless listed under **Open**.

### Phase 2 — Android (APK via Capacitor)
- Wrap `apps/web` with Capacitor; build a debug APK first, signed release later.
- `FileStore` Android implementation (Capacitor Filesystem). First check whether OPFS inside the Android WebView is reliable enough to reuse the web implementation.
- Import from the Android file picker; hardware back button; status bar/safe areas; keep-screen-on while reading.
- **Validate on a low-end device:** long-strip performance (risk accepted in planning) and memory with a 200 MB file.
- **Open:** "Abrir com Estante" (share/open intent) in Phase 2 or later? Distribution: GitHub Releases only, or also F-Droid?

### Phase 3 — Accounts (backend appears)
- `apps/api`: NestJS + Prisma + PostgreSQL; `docker-compose.yml` with api + postgres bound to `127.0.0.1`; image published to GHCR. Zod contracts shared via `@estante/shared`.
- **Auth per the security baseline in `ARCHITECTURE.md`:** argon2id, in-memory short JWT, rotating per-device refresh token with reuse detection, httpOnly cookie on web / Keystore storage on Android, rate limiting, helmet, CORS allowlist.
- First user on a server = instance admin; sign-up closed or invite-only (admin chooses). "Entrar" asks for the server address first. Device/session list with revoke.
- The app keeps working 100% without an account; logging in only adds capabilities.
- **Open:** password reset and e-mail verification on self-hosted servers without SMTP (admin-generated reset link?).

### Phase 4 — Groups (the differentiator)
- Data: `Group`, `Membership` (owner/admin/member), `Invite` (hashed token, expiry, max uses, revocable), `GroupWork`/`GroupFile` (`uploadedBy`, `sha256`), `StorageConfig` (encrypted).
- Permissions: table in `ARCHITECTURE.md` (decided).
- **BYO Storage:** `StorageProvider` with `S3Compatible` (R2, B2, MinIO… — endpoint, bucket, access key, secret) and `LocalDisk`. S3 secret encrypted with AES-256-GCM, never leaves the server. "Testar e conectar" validates credentials and applies `PutBucketCors`.
- Files go **client ↔ bucket via presigned URLs** (PUT with exact `Content-Length` approved by the quota guard; short-lived GET). `LocalDisk` streams through the API with HTTP Range support.
- **Hard quota guard** set by the owner (suggested 9.5 GB); upload refused if `used + size > limit`.
- **Optional WebP recompression** of `.cbz` pages at upload (client-side, toggle "Otimizar espaço"); AVIF stays deferred.
- Dedup inside the group by `sha256` **or** `sourceSha256` (WebP recompression changes the stored bytes, so the source hash is what matches across members). Members "pull" works to their device (`FileStore`) to read offline; progress stays private per user.
- Group deletion / member exit: decided (owner confirms by typing the name, optional bucket wipe; local copies stay and become personal with "grupo encerrado"; access cut immediately).
- **Open:** max members per group; invite delivery (link only?); what a member sees of a work they have not downloaded yet (cover + metadata only?).

### Phase 5 — Full reader + social
- Double page (spread with cover offset, auto-detect wide pages), crop borders (`OffscreenCanvas`), warm filter, zoom/pan.
- EPUB highlights and notes anchored by CFI; in-book search.
- Group social: friends' progress on the work page, per-chapter comments with **anti-spoiler** blur for members behind that chapter.

### Phase 6 — External sources
- OPDS 1.2/2.0 + OPDS-PSE client (Komga, Kavita, Suwayomi, Calibre-Web, public-domain catalogs).
- Trackers: AniList, MyAnimeList (OAuth), Hardcover/OpenLibrary for books.
- Repository stays neutral: **no piracy sources or scrapers** in this repo.
- **Open:** on the web, catalogs without CORS need a proxy — through the user's own API (logged in) or OPDS only when the server allows CORS?

### Phase 7 — Personal sync (last)
- Same account on several devices = one personal library (works, files, progress, settings).
- Uses the sync-ready fields from day one (`updatedAt`, tombstones, client UUID v7, `ownerId`).
- Personal files need storage per account (the user's own BYO Storage).
- **Open:** conflict policy (last-write-wins per record? furthest progress wins for `Progress`?), push/pull protocol.

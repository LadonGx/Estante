# Design — Dark Matte

> Source of truth for UI code. **When a mockup and this file disagree, this file wins** (mockups are generated images and may invent colors, sizes or copy).
> Mockups: `phase-N/`, named after the feature they illustrate: `feat-NN-<screen>[-<variant>].png` (e.g. `phase-1/feat-07-reader-visual-hud.png`). A spec may reference a mockup that does not exist yet; build from the spec and this file.
> Mockups and screenshots never show copyrighted covers or characters, and never any product name other than **Estante**.

## Color tokens

| Token | Dark Matte (default) | OLED black (optional) | Light (optional) | Use |
|---|---|---|---|---|
| `--bg` | `#0A0B0F` | `#000000` | `#F4F5F8` | Page background |
| `--surface` | `#121520` | `#0A0B0F` | `#FFFFFF` | Cards, synopsis, chapter rows, panels |
| `--elevated` | `#181C2B` | `#12141C` | `#ECEEF4` | Hover, secondary pills, inputs |
| `--border` | `rgba(255,255,255,0.08)` | `rgba(255,255,255,0.10)` | `rgba(15,23,42,0.10)` | 1px hairlines |
| `--text` | `#F2F4FA` | `#F5F6FA` | `#121420` | Titles and body text |
| `--muted` | `#939BB2` | `#8E95AA` | `#5B6278` | Metadata, dates, subtitles |
| `--accent` | `#8B5CF6` | `#8B5CF6` | `#7C3AED` | Primary CTA, active tab, progress bar, unread badge |
| `--success` | `#22C55E` | `#22C55E` | `#15803D` | Ongoing status, offline indicator |
| `--warning` | `#F5B041` | `#F5B041` | `#D97706` | Hiatus status, ratings |
| `--reader-bg` | `#050608` | `#000000` | `#FAF8F4` | Reader stage (neutral so page colors stay true) |

## Typography
- **UI:** `Plus Jakarta Sans` (body/menus), `Sora` (display titles), `JetBrains Mono` (page/chapter numbers and progress only).
- **EPUB reader:** `Literata` (serif, default) with a sans option; column width `50ch–72ch`.

## Rules
- **Never show file extensions** (`.cbz`, `.cbr`, `.epub`, `.pdf`) in titles or cards — only in technical metadata.
- Library is the home screen. **Clean top bar** by default; sidebar only as an option in Settings; bottom navigation on mobile. Reading mode hides all global navigation.
- Covers keep their real aspect ratio (`2:3` / `5:7`), rounded corners.
- Accessibility: visible focus, `prefers-reduced-motion`, AA+ contrast, color is never the only signal.
- All UI copy in **PT-BR**.

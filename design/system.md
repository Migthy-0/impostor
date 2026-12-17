# Migthy Games — Design System

Synced from the current CSS and markup. Only values present in the sources are recorded; nothing is invented.

Sources (READ-ONLY):
- `src/shared/styles/game-shell.css` — game SPA tokens, shared components (topbar, buttons, cards, dock, sheets, price stepper, «Las mesas» end table), entry screen, motion (formerly `src/style.css`).
- `src/shared/styles/rooms.css` — cartelera de boletos shared vocabulary: salas list (`.rooms-*`, `.rooms-ticket*`), name/avatar (`.name-*`), lobby (`.lobby-screen`, `.game-banner*`, `.player-ticket*`).
- `src/games/impostor/config.css` — Impostor config screen, scoped to `.config-screen`.
- `src/games/impostor/mansion-clue.css` — Impostor «Mansión Clue» theme overrides, scoped to `[data-game="impostor"]` (shared home/lobby stay unchanged for Subasta/Basta).
- `src/games/subasta/subasta-config.css` — Subasta theme/lot config, scoped to `.subasta-config-screen` plus the shared `.gen-overlay--catalog`.
- `src/games/subasta/subasta-game.css` — Subasta in-game / Registro D, scoped to `.subasta-game`.
- `src/games/basta/basta.css` — Basta answer sheet and mode selector, scoped to `.basta-*`.
- `src/styles/tailwind.css` — hub Tailwind 4 entry and `@theme` tokens (imported only by `src/layouts/Layout.astro`).
- `src/styles/global.css` — hub shell components Tailwind utilities do not express: `:root` (`--sab`), `.music-btn`, `.install-sheet*`, `.app-version`, `.vp-diag`.
- Hub markup: `src/layouts/Layout.astro` (header, brand, install pill, background, music button) and `src/pages/index.astro` (hero, ticket-style game cards) express the hub look as Tailwind utilities over the `@theme` tokens.
- Markup and runtime behavior: `src/pages/index.astro`, `src/pages/impostor.astro`, `src/pages/subasta.astro`, `src/pages/basta.astro`, `src/layouts/Layout.astro`, `src/layouts/GameLayout.astro`, `src/shared/screens/*.js`, `src/games/impostor/screens/*.js`, `src/games/subasta/screens/*.js`, `src/games/basta/*.js`, `src/shared/components/*.js`, `src/games/subasta/components/*.js`, `src/shared/install-prompt.js`, `src/shared/icons.js`, `src/shared/avatars.js`, `src/shared/avatar.js`, `src/shared/app-version.js`, `src/shared/ui.js`, `src/shared/lifecycle.js`, `src/shared/viewport.js`.

Scope notes:
- Only two `:root` blocks exist: one at the top of `src/shared/styles/game-shell.css` (plus a second block near the entry-screen rules that repeats `--violet`, `--lilac`, `--magenta`, `--glow-v`, `--glow-r` with the same values) and one in `src/styles/global.css` holding only `--sab`. The hub palette, radii, font, shadows and hub background now live in the Tailwind 4 `@theme` block of `src/styles/tailwind.css` (`--color-*`, `--radius-*`, `--font-*`, `--shadow-*`, `--text-shadow-*`, `--background-image-*`, `--animate-*`). No `[data-theme]` blocks exist.
- The game `:root` and the hub `@theme` disagree on two shared tokens: `--radius` (`16px`) vs `--radius-hub` (`18px`), and `--shadow` (game) vs `--shadow-hub` (hub). The old hub `:root` overrides for `--radius` / `--shadow` no longer exist.
- The hub `@theme` has no `--line` / `--line-soft` / `--violet-lit`; hub markup and `global.css` use literals (`rgb(168 85 247 / 0.4)`, etc.).
- The cartelera screens define per-scope families on top of the shared tokens: `--gc`, `--gc-soft`, `--gc-line`, `--gc-glow` (ticket/badge game color), `--gc-deep`, `--gc-btn`, `--gc-btn-border`, `--gc-btn-shadow` (lobby CTA), `--stub` / `--stub-h` (ticket stub size), `--lv` (difficulty option), `--rot` (ticket tilt), `--pulse-1..4` and `--btn-shadow` (CTA pulse keyframes), `--av` (avatar color), `--dot` (difficulty dot), `--home-art` (entry art size).
- Legacy Subasta classes in `game-shell.css` (`.subasta-screen`, `.subasta-main`, `.item-card`, `.subasta-table`, `.reg-table`, `.gen-overlay`, `.step-btn`…) remain in the file, but the shipped Subasta screens style themselves through `.subasta-config-screen` / `.subasta-game` (`subasta-config.css`, `subasta-game.css`), documented below.

## Colors

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--bg` | `#0d0b1e` | App + hub background; primary button text on `--accent` | `src/shared/styles/game-shell.css` `:root`; hub `--color-bg` `src/styles/tailwind.css` `@theme` |
| `--surface` | `#16122e` | Cards, buttons, rows, sheets, panel gradient base | `src/shared/styles/game-shell.css` `:root`; hub `--color-surface` `src/styles/tailwind.css` `@theme` |
| `--surface-2` | `#1f1a45` | Raised surfaces, panel gradient top, menus, sheets | `src/shared/styles/game-shell.css` `:root`; hub `--color-surface-2` `src/styles/tailwind.css` `@theme` |
| `--surface-3` | `#2a2358` | Slot base, ticket border, hub card border | `src/shared/styles/game-shell.css` `:root`; hub `--color-surface-3` `src/styles/tailwind.css` `@theme` |
| `--accent` | `#ff4d6d` | Primary red action, brand mark, primary button gradient, Impostor ticket band, logo gradient stop | `src/shared/styles/game-shell.css` `:root`; hub `--color-accent` `src/styles/tailwind.css` `@theme` |
| `--accent-deep` | `#c9184a` | Primary button border / deep gradient stop | `src/shared/styles/game-shell.css` `:root`; hub `--color-accent-deep` `src/styles/tailwind.css` `@theme` |
| `--accent-2` | `#4dc9ff` | Cyan secondary accent: Basta ticket, criteria U, levels | `src/shared/styles/game-shell.css` `:root`; hub `--color-accent-2` `src/styles/tailwind.css` `@theme` |
| `--gold` | `#f7c948` | Prices, warnings, Subasta ticket, host crown, criteria L | `src/shared/styles/game-shell.css` `:root`; hub `--color-gold` `src/styles/tailwind.css` `@theme` |
| `--win` | `#4ade80` | Success: copied flag, win verdict, money left, open-room state | `src/shared/styles/game-shell.css` `:root`; hub `--color-win` `src/styles/tailwind.css` `@theme` |
| `--text` | `#f4f2ff` | Primary text | `src/shared/styles/game-shell.css` `:root`; hub `--color-text` `src/styles/tailwind.css` `@theme` |
| `--text-dim` | `#9b94c0` | Hints, labels, dim icons, version badge | `src/shared/styles/game-shell.css` `:root`; hub `--color-text-dim` `src/styles/tailwind.css` `@theme` |
| `--violet` | `#a855f7` | Violet neon: borders, dock edge, active outlines, spotlight, avatar ring | `src/shared/styles/game-shell.css` `:root`; hub `--color-violet` `src/styles/tailwind.css` `@theme` |
| `--lilac` | `#d8b4fe` | Light violet text/accent: focus, labels, icons, selected chips, code | `src/shared/styles/game-shell.css` `:root`; hub `--color-lilac` `src/styles/tailwind.css` `@theme` |
| `--magenta` | `#e879f9` | Danger/alert pink: lose verdict, money-out, lever danger, criteria Q | `src/shared/styles/game-shell.css` `:root`; hub `--color-magenta` `src/styles/tailwind.css` `@theme` |
| `--violet-lit` | `#c084fc` | AA-safe violet for small text on surfaces (criteria T column) | `src/shared/styles/game-shell.css` `:root` (game only) |
| `--line` | `rgb(168 85 247 / 0.5)` | Violet borders, dividers, field/switch rings, ticket edges | `src/shared/styles/game-shell.css` `:root` (game only) |
| `--line-soft` | `rgb(168 85 247 / 0.28)` | Soft violet borders, table row separators, inactive chip borders | `src/shared/styles/game-shell.css` `:root` (game only) |

Hub literals (hub `@theme` has no `--line` / `--line-soft` / `--violet-lit`; hub markup and `global.css` use literals):
- `rgb(168 85 247 / 0.4)` — `global.css` `.music-btn` border; `rgb(168 85 247 / 0.5)` — `Layout.astro` `.install-btn` border and `global.css` `.install-sheet__close` border; `rgb(168 85 247 / 0.1)` — `.install-btn` background; `rgb(168 85 247 / 0.16)` — `.install-sheet__icon` background; `rgb(168 85 247 / 0.18)` — hub music-on background.
- `rgb(13 11 30 / 0.72)` — `Layout.astro` hub header and `global.css` `.install-sheet` backdrop; `rgb(244 242 255 / 0.08)` — hub header bottom border; `rgb(0 0 0 / 0.35)` — `.music-btn` background.
- `rgb(255 77 109 / 0.08)` — hub hero kicker background (`index.astro`); `rgb(255 77 109 / 0.14)` / `rgb(255 77 109 / 0.55)` — Impostor ticket icon box and border in `index.astro`; `rgb(247 201 72 / 0.14)` / `rgb(247 201 72 / 0.55)` — Subasta; `rgb(77 201 255 / 0.14)` / `rgb(77 201 255 / 0.55)` — Basta; `rgb(216 180 254 / 0.3)` — ticket perforation dashed border.
- `rgb(0 0 0 / 0.5)` + `inset 0 1px 0 rgb(255 255 255 / 0.06)` — `index.astro` `.game-card` shadow.

Game literals worth knowing:
- Difficulty dots `.level-dot` default `var(--dot, #888)`; `.level-easy --dot: #4ade80`, `.level-medium --dot: #facc15`, `.level-hard --dot: #f87171`; Impostor config `.diff-opt--medium --lv: #facc15`, `.diff-opt--hard --lv: #f87171`.
- Gold sphere `.gen-ball`: `radial-gradient(circle at 35% 30%, #ffe9a3, var(--gold) 60%, #a97b0d)`; Subasta lobby `--gc-deep: #a97b0d`.
- Player fallback colors (`src/shared/avatar.js`): `#ff5f7e`, `#5fd4ff`, `#ffcc66`, `#6ee7a0`, `#ff9f5a`, `#7aa2ff`, `#c49bff`, `#4fd1c5`.
- Alpha overlays recur as `rgb(255 255 255 / …)` (sheen) and `rgb(0 0 0 / …)` (depth/backdrop).

## Tailwind `@theme` tokens (hub)

Defined in `src/styles/tailwind.css` `@theme`; consumed by `src/layouts/Layout.astro`, `src/pages/index.astro` and `src/styles/global.css` as `--color-*`, `--radius-*`, `--font-*`, `--shadow-*`, `--text-shadow-*`, `--background-image-*`, `--animate-*`.

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--color-bg` | `#0d0b1e` | `bg-bg`; hub page + text on CTA | `src/styles/tailwind.css` `@theme` |
| `--color-surface` | `#16122e` | `to-surface` ticket gradient bottom | `src/styles/tailwind.css` `@theme` |
| `--color-surface-2` | `#1f1a45` | `from-surface-2` ticket gradient top | `src/styles/tailwind.css` `@theme` |
| `--color-surface-3` | `#2a2358` | ticket border | `src/styles/tailwind.css` `@theme` |
| `--color-accent` | `#ff4d6d` | hero kicker, Impostor ticket band/CTA | `src/styles/tailwind.css` `@theme` |
| `--color-accent-deep` | `#c9184a` | accent deep | `src/styles/tailwind.css` `@theme` |
| `--color-accent-2` | `#4dc9ff` | Basta ticket band/CTA, focus outline | `src/styles/tailwind.css` `@theme` |
| `--color-gold` | `#f7c948` | Subasta ticket band/CTA | `src/styles/tailwind.css` `@theme` |
| `--color-win` | `#4ade80` | win semantic | `src/styles/tailwind.css` `@theme` |
| `--color-text` | `#f4f2ff` | `text-text` | `src/styles/tailwind.css` `@theme` |
| `--color-text-dim` | `#9b94c0` | `text-text-dim` | `src/styles/tailwind.css` `@theme` |
| `--color-violet` | `#a855f7` | `global.css` install sheet card border, `.vp-diag` border | `src/styles/tailwind.css` `@theme` |
| `--color-lilac` | `#d8b4fe` | install pill, music on, focus outline | `src/styles/tailwind.css` `@theme` |
| `--color-magenta` | `#e879f9` | magenta semantic | `src/styles/tailwind.css` `@theme` |
| `--radius-hub` | `18px` | `global.css` `.install-sheet__card` radius | `src/styles/tailwind.css` `@theme` |
| `--radius-ticket` | `16px` | hub `.game-card` `rounded-ticket` | `src/styles/tailwind.css` `@theme` |
| `--radius-sticker` | `12px` | sticker radius | `src/styles/tailwind.css` `@theme` |
| `--radius-btn` | `10px` | button radius | `src/styles/tailwind.css` `@theme` |
| `--font-sans` | `system-ui, -apple-system, sans-serif` | `font-sans` on `Layout.astro` | `src/styles/tailwind.css` `@theme` |
| `--shadow-hub` | `0 18px 40px rgb(0 0 0 / 0.45)` | `global.css` `.install-sheet__card` | `src/styles/tailwind.css` `@theme` |
| `--shadow-card` | `0 12px 28px rgb(0 0 0 / 0.5), inset 0 1px 0 rgb(255 255 255 / 0.06)` | ticket card shadow | `src/styles/tailwind.css` `@theme` |
| `--shadow-glow-v` | `0 0 18px rgb(168 85 247 / 0.55), 0 0 44px rgb(168 85 247 / 0.3)` | `shadow-glow-v` hover/focus | `src/styles/tailwind.css` `@theme` |
| `--text-shadow-neon-soft` | `0 0 10px rgb(216 180 254 / 0.55), 0 0 26px rgb(168 85 247 / 0.55)` | `text-shadow-neon-soft` | `src/styles/tailwind.css` `@theme` |
| `--background-image-hub` | `radial-gradient(1100px 480px at 50% -12%, rgb(255 77 109 / 0.16), transparent 60%), radial-gradient(800px 420px at 88% 108%, rgb(77 201 255 / 0.1), transparent 55%), linear-gradient(transparent, rgb(0 0 0 / 0.35))` | `bg-hub` on `Layout.astro` | `src/styles/tailwind.css` `@theme` |
| `--animate-fade-in-up` | `fade-in-up 0.6s ease-in-out backwards` | `motion-safe:animate-fade-in-up`; `backwards` releases the final transform so tilted cards stay unheld and sharp | `src/styles/tailwind.css` `@theme` |

## Background depth

Always `background-attachment: fixed`. The game and hub currently paint different ambient layers.

Game (`src/shared/styles/game-shell.css` `html, body`):
1. Violet radial top-center: `radial-gradient(1000px 520px at 50% -12%, rgb(168 85 247 / 0.2), transparent 62%)`
2. Magenta radial bottom-right: `radial-gradient(800px 400px at 85% 112%, rgb(232 121 249 / 0.08), transparent 55%)`
3. Bottom-up vignette: `linear-gradient(transparent, rgb(0 0 0 / 0.4))`

Hub (`src/styles/tailwind.css` `@theme` `--background-image-hub`, applied as `bg-hub` on the `<body>` in `src/layouts/Layout.astro`):
1. Pink radial top-center: `radial-gradient(1100px 480px at 50% -12%, rgb(255 77 109 / 0.16), transparent 60%)`
2. Cyan radial bottom-right: `radial-gradient(800px 420px at 88% 108%, rgb(77 201 255 / 0.1), transparent 55%)`
3. Bottom-up vignette: `linear-gradient(transparent, rgb(0 0 0 / 0.35))`

Game screens also paint a violet spotlight (Impostor only):
- `.screen:not(.home):not(.subasta-game)` gets the violet radial `radial-gradient(ellipse 70% 38% at 50% 55%, rgb(168 85 247 / 0.2), transparent 70%)`, and its `::before` sits behind content at the top center: width `min(100%, 560px)`, height `55%`, gradient `linear-gradient(180deg, rgb(216 180 254 / 0.16), rgb(168 85 247 / 0.03) 80%, transparent)`, `clip-path: polygon(42% 0, 58% 0, 100% 100%, 0 100%)`. `.subasta-game` is excluded because it paints its own auction-house stage (`subasta-game.css` `.auction-backdrop` / `.auction-valance`).
- `.screen.home` uses `.home-beam` with a wider beam: `min(130%, 640px)`, height `70%`, `linear-gradient(180deg, rgb(216 180 254 / 0.3), rgb(168 85 247 / 0.05) 80%, transparent)`, `clip-path: polygon(44% 0, 56% 0, 100% 100%, 0 100%)`.

Per-game no-cone rule (v2.16.2): every Basta and Subasta screen root carries `data-game="basta"` / `data-game="subasta"` (the Basta mode/play/result screens, Subasta config and end, and the shared join screen set it in markup; the shared home/lobby inherit the page's game). `.screen[data-game="basta"]::before, .screen[data-game="subasta"]::before { display: none }` removes the generic top-center cone, and `.screen[data-game="basta"] .home-beam, .screen[data-game="subasta"] .home-beam { display: none }` removes the entry beam — so only Impostor keeps the stage light (and re-paints its own wallpaper in `mansion-clue.css`).

Per-game home wallpaper (v2.17.0): on the per-game rooms screen, `.screen.rooms-screen[data-game="basta"|"subasta"]` swaps the shared pink/cyan ambient wash for a game-tinted radial (`#4dc9ff` cyan for Basta, `#f7c948` gold for Subasta) and layers a full-bleed ghost wallpaper (`.rooms-wallpaper`, a pure inline SVG behind the stage, `aria-hidden`, `pointer-events: none`). Basta paints a ruled notebook with category names and A/Ñ/B letter ghosts; Subasta a perforated lot-ticket roll with LOTE 07/12/21 stubs, dashed perforation and `$` coin circles. Impostor keeps its Mansión Clue background and the global `/salas` hub (no `data-game`) mounts no wallpaper.

## Typography

Font stacks:
- Body/UI: `system-ui, -apple-system, sans-serif` (`src/shared/styles/game-shell.css` `html, body`; hub `--font-sans` in `src/styles/tailwind.css` `@theme`, applied as `font-sans` on `src/layouts/Layout.astro`).
- Mono: `ui-monospace, monospace` (`.room-code`, `.mono`, `.topbar-code`).
- Version badge: `ui-monospace, SFMono-Regular, Menlo, monospace` (`.app-version`).
- Diagnostics: `ui-monospace, SFMono-Regular, monospace` (`.vp-diag`).

| Element | Size | Weight | Notes | Source |
| --- | --- | --- | --- | --- |
| Game logo `.logo` | `clamp(2.5rem, 12vw, 4rem)` | 900 | uppercase; margin 0 | `src/shared/styles/game-shell.css` `.logo` |
| Home logo `.home .logo` | short viewports: `clamp(2rem, 8dvh, 3rem)` (≤700h), `clamp(1.7rem, 9dvh, 2.4rem)` (≤560h) | 800 | `letter-spacing: 0.22em`, `padding-left: 0.22em`, `color: var(--text)`, `text-shadow: 0 0 12px rgb(216 180 254 / 0.7), 0 0 32px rgb(168 85 247 / 0.8), 0 0 64px rgb(232 121 249 / 0.5)` | `src/shared/styles/game-shell.css` `.home .logo` |
| Hub kicker `.kicker` | `0.68rem` | 800 | uppercase, `letter-spacing: 0.14em`, accent border/color, `rgb(255 77 109 / 0.08)` background, `rotate(-2deg)` (Tailwind utilities in `index.astro`, class kept as `kicker`) | `src/pages/index.astro` |
| Hub hero `.hero__title` | `clamp(2.25rem, 11.8vw, 3rem)` | 900 | `line-height: 0.86`, `letter-spacing: -0.03em`, uppercase, gradient `95deg` `--text` 22% → `--lilac` 66% → `--accent` clip text | `src/pages/index.astro` |
| Hub subtitle `.hero__sub` | `0.95rem` | 600 | `line-height: 1.35`, `--text-dim`, `rotate(-0.6deg)`, max-width `34rem` | `src/pages/index.astro` |
| Hub section title `.games__title` | `0.72rem` | 800 | uppercase, `letter-spacing: 0.16em`, `--text-dim`, 1px gradient rule (`--line-soft` → transparent) via `::after` | `src/pages/index.astro` |
| Game card name `.game-card__name` | `1.4rem` | 900 | uppercase, `line-height: 0.95`, `letter-spacing: -0.01em`, `text-shadow-neon-soft`, `overflow-wrap: anywhere` | `src/pages/index.astro` |
| Game card desc `.game-card__desc` | `0.8rem` | — | `line-height: 1.3`, `--text-dim` | `src/pages/index.astro` |
| Game card CTA `.game-card__cta` | `0.64rem` | 900 | uppercase, `letter-spacing: 0.04em`, radius `8px`, `--bg` text on game color (`--accent` / `--gold` / `--accent-2`), glow shadow | `src/pages/index.astro` |
| Game card badge `.game-card__badge` | `0.64rem` | 800 | uppercase, `letter-spacing: 0.06em`, `--text-dim`, radius `6px`, dashed `rgb(244 242 255 / 0.14)` border | `src/pages/index.astro` |
| Install button `.install-btn` | `0.82rem` | 700 | `letter-spacing: 0.04em`, `--lilac` (Tailwind utilities in `Layout.astro`) | `src/layouts/Layout.astro` |
| Install sheet text `.install-sheet__text` | `1rem` | — | `line-height: 1.4` | `src/styles/global.css` `.install-sheet__text` |
| Install sheet close `.install-sheet__close` | `0.85rem` | 700 | `--lilac` | `src/styles/global.css` `.install-sheet__close` |
| Screen heading `.screen h2` | `1.5rem` | 800 | uppercase, `letter-spacing: 0.12em`, `--text`, `text-shadow: var(--neon-soft)` | `src/shared/styles/game-shell.css` `.screen h2` |
| Register title `.register-title` | `1.15rem` → `1.3rem` desktop (≥640px) | 800 | uppercase, `letter-spacing: 0.12em`, `--neon-soft`; margin `0 0 1rem` (`1.25rem` desktop) | `src/shared/styles/game-shell.css` `.register-title` |
| Item name `.item-name` | `2.2rem` | 900 | uppercase, `letter-spacing: 0.04em`, `--neon-soft`, `overflow-wrap: anywhere` | `src/shared/styles/game-shell.css` `.item-name` |
| End headline `.headline-title` | `1.65rem` | 800 | `line-height: 1.1`, `letter-spacing: 0.01em`, no transform, `text-wrap: balance`, `--neon-soft` | `src/shared/styles/game-shell.css` `.headline-title` |
| End kicker `.headline-kicker` | `0.82rem` | 700 | pill, `letter-spacing: 0` | `src/shared/styles/game-shell.css` `.headline-kicker` |
| Body | `1rem` | 400 | — | both `html, body` |
| Button label `.btn` | `1.05rem` | 700 | — | `src/shared/styles/game-shell.css` `.btn` |
| Back button `.btn.ghost.back` | `0.95rem` | 700 | padding `0.55rem 0.85rem`, min-height `2.8rem`, `--lilac` | `src/shared/styles/game-shell.css` `.btn.ghost.back` |
| Field `.field` | `1.1rem` | inherit | centered; min-height `3.1rem` | `src/shared/styles/game-shell.css` `.field` |
| Code field `.field.code` | `2rem` | inherit | `letter-spacing: 0.3em` (inherits body font; not mono) | `src/shared/styles/game-shell.css` `.field.code` |
| Room code `.room-code` | `clamp(1.8rem, 12vw, 3rem)` | 700 | mono, `letter-spacing: 0.3em`, `--lilac`, `--neon-soft` | `src/shared/styles/game-shell.css` `.room-code` |
| Room code in chip `.code-chip .room-code` | `clamp(1.5rem, 9vw, 2.2rem)` | 700 | mono | `src/shared/styles/game-shell.css` `.code-chip .room-code` |
| Topbar title `.topbar .topbar-title` | `0.9rem` | 800 | uppercase, `letter-spacing: 0.12em`, ellipsis | `src/shared/styles/game-shell.css` `.topbar-title` |
| Topbar code `.topbar .topbar-code` | `0.85rem` | — | mono, `letter-spacing: 0.2em`, `--lilac` | `src/shared/styles/game-shell.css` `.topbar-code` |
| Countdown `.countdown` | `clamp(7rem, 42vw, 13rem)` | 900 | `--text`, tabular-nums, `line-height: 1`, `text-shadow: var(--neon)` | `src/shared/styles/game-shell.css` `.countdown` |
| Countdown label `.countdown-label` | `0.9rem` | — | uppercase, `letter-spacing: 0.14em`, `--lilac` | `src/shared/styles/game-shell.css` `.countdown-label` |
| Hint base `.hint` | inherited | — | `--text-dim`, margin 0; specific usages set `.85rem` / `.88rem` / `.95rem` / `.78rem` / `.9rem` | `src/shared/styles/game-shell.css` `.hint` and variants |
| Status / notice line `.status-line`, `.redeal-error` | `0.88rem` | — | `--gold`, centered with `0.35rem` gap | `src/shared/styles/game-shell.css` `.status-line, .redeal-error` |
| Footnote `.footnote` | `0.85rem` | — | `--text-dim`, inline-flex, gap `0.4rem` | `src/shared/styles/game-shell.css` `.footnote` |
| Category chip `.cat-chip`, `.player-chip` | `0.94rem` | 600 | pill, min-height `2.8rem` | `src/shared/styles/game-shell.css` `.cat-chip, .player-chip` |
| Room badge `.player-count-badge`, `.waiting-chip` | `0.95rem` | — | pill, `--lilac`, gap `0.5rem` | `src/shared/styles/game-shell.css` `.player-count-badge, .waiting-chip` |
| Step value `.step-value` | `2rem` → `2.4rem` desktop | 800 | `--gold`, tabular-nums, text-shadow `0 0 14px rgb(247 201 72 / 0.4)` | `src/shared/styles/game-shell.css` `.step-value` |
| Word card `.card .word` | `1.9rem` | 900 | `--neon-soft`, padding `1rem` | `src/shared/styles/game-shell.css` `.card .word` |
| Card helper `.card-helper` | `0.8rem` | — | centered `--text-dim`, `min-height: 1.2em`, outside the card for both roles | `src/games/impostor/partida.css` `.card-helper` |
| Verdict heading `.verdict h3` | `1.5rem` | — | uppercase, `letter-spacing: 0.08em`, `--neon-soft` | `src/shared/styles/game-shell.css` `.verdict h3` |
| Legend / criteria table `.chars` | `0.66rem` header, `0.8rem` cells, `0.84rem` name | 800/600/700 | see «Las mesas» rules | `src/shared/styles/game-shell.css` `.chars` |
| Version badge `.app-version` | `0.625rem` (`0.5rem` ≤700h) | — | mono, `line-height: 1`, `letter-spacing: 0.04em`, `--text-dim` | `src/shared/styles/game-shell.css` `.app-version`; `src/styles/global.css` `.app-version` |

## Spacing

| Context / token | Value | Source |
| --- | --- | --- |
| Screen padding (game) | `var(--topbar-h) 1.5rem calc(2rem + var(--sab))` | `src/shared/styles/game-shell.css` `.screen` |
| Screen section gap | `1rem` | `src/shared/styles/game-shell.css` `.screen` |
| Has-dock screen padding | `var(--topbar-h) 0 0` | `src/shared/styles/game-shell.css` `.screen.has-dock` |
| Stage padding | `0.75rem 1.5rem 1rem`, max-width `520px` | `src/shared/styles/game-shell.css` `.has-dock > .stage` |
| Dock padding | `1rem 1.25rem calc(0.75rem + max(0.75rem, var(--sab)))` | `src/shared/styles/game-shell.css` `.dock` |
| Dock gap | `0.75rem` (`0.55rem` ≤700h) | `src/shared/styles/game-shell.css` `.dock` |
| Hub padding | `px-4 pt-[0.15rem] pb-[calc(2rem+var(--sab))]`, max-width `720px`, gap `0.85rem` | `src/pages/index.astro` `<main>` |
| Hub header padding | `px-5 py-[0.9rem]` (gap `1rem`, `justify-between`) | `src/layouts/Layout.astro` `<header class="hub-header">` |
| Hub section gap | hero gap `0.4rem` (`px-[0.1rem] pt-[0.2rem]`); games gap `0.75rem` (`mt-[0.15rem]`); card list gap `0.85rem` | `src/pages/index.astro` `<section>` utilities |
| Hero padding | `px-[0.1rem] pt-[0.2rem]`, gap `0.4rem` | `src/pages/index.astro` hero section |
| Install button spacing | `gap: 0.4rem`, `height: 2.75rem` (`h-11`), `padding: 0 0.9rem` (icon-only `2.75rem` ≤360px) | `src/layouts/Layout.astro` `.install-btn` utilities |
| Install sheet padding | `1rem 1rem calc(var(--sab) + 1rem)`; card `1.35rem 1.25rem 1.2rem`, gap `0.85rem` | `src/styles/global.css` `.install-sheet`, `.install-sheet__card` |
| Button padding | `0.8rem 1.25rem`; min-height `3.1rem`; gap `0.55rem` | `src/shared/styles/game-shell.css` `.btn` |
| Back button padding | `0.55rem 0.85rem`; min-height `2.8rem` | `src/shared/styles/game-shell.css` `.btn.ghost.back` |
| Dock button | width `100%`, min-height `3.25rem` (`3rem` ≤700h, `2.9rem` ≤560h) | `src/shared/styles/game-shell.css` `.dock > .btn` and media |
| Field padding | `0.95rem 1rem`; min-height `3.1rem` | `src/shared/styles/game-shell.css` `.field` |
| Item card padding | `2rem 1.5rem` | `src/shared/styles/game-shell.css` `.item-card` |
| Sheet padding (info / register) | `1.2rem 1.1rem` / `1.5rem 1.25rem` (`2rem 2.5rem` desktop) | `src/shared/styles/game-shell.css` `.info-sheet`, `.register-sheet` |
| Config rail gap | `1.4rem` (`.config .stage`) | `src/shared/styles/game-shell.css` `.config .stage` |
| Players / cat chips gap | `0.5rem` | `src/shared/styles/game-shell.css` `.players`, `.cat-chips` |
| Action / vote stack gap | `0.8rem` | `src/shared/styles/game-shell.css` `.actions, .vote-list` |
| Common micro-spacing values | `0.1rem`, `0.2rem`, `0.3rem`, `0.4rem`, `0.45rem`, `0.5rem`, `0.55rem`, `0.6rem`, `0.65rem`, `0.7rem`, `0.75rem`, `0.8rem`, `0.85rem`, `0.9rem`, `0.95rem`, `1rem`, `1.1rem`, `1.2rem`, `1.25rem`, `1.4rem`, `1.5rem`, `2rem`, `2.5rem`, `3rem`, `4rem` | both CSS sources |
| `--sat` | `env(safe-area-inset-top, 0px)` | Top status-bar inset used by topbar, screen padding and home dock | `src/shared/styles/game-shell.css` `:root` |
| `--sab` | `env(safe-area-inset-bottom, 0px)` | Bottom gesture-bar inset used by docks, sheets, version badge | `src/shared/styles/game-shell.css` `:root` |
| `--sab` (html.edge-nav) | `max(var(--edge-nav, 48px), env(safe-area-inset-bottom, 0px))` | Reserved bottom strip when the platform paints its navigation band and env reports 0 | `src/shared/styles/game-shell.css` `html.edge-nav` |
| `--edge-nav` | `0px` | Default for the reserved bottom strip; set at runtime when needed | `src/shared/styles/game-shell.css` `:root` |
| `--topbar-h` | `calc(3.3rem + var(--sat))` | Topbar height / screen top padding; `src/shared/viewport.js` replaces it with the measured bar height | `src/shared/styles/game-shell.css` `:root` |
| `--app-h` | `var(--app-h, 100dvh)` | Runtime fallback read by layout; measured visual viewport written by `src/shared/viewport.js`; `100dvh` is the first-paint fallback | `src/shared/styles/game-shell.css`, `src/styles/global.css` |

Component-scoped custom properties:

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--home-art` | `clamp(4rem, 30dvh, 17rem)` | Entry-screen art size that shrinks with short viewports | `src/shared/styles/game-shell.css` `.screen.home` |
| `--dot` | `#888` | Fallback difficulty dot; `.level-easy` `#4ade80`, `.level-medium` `#facc15`, `.level-hard` `#f87171` | `src/shared/styles/game-shell.css` `.level-dot`, `.level-easy/medium/hard` |

## Radius

| Token / context | Value | Usage | Source |
| --- | --- | --- | --- |
| `--radius` (game) | `16px` | info/register sheets, item card, dock top corners, mesa/key cards, end cards | `src/shared/styles/game-shell.css` `:root` |
| `--radius` (hub) | `18px` | `--radius-hub`; install sheet card | `src/styles/tailwind.css` `@theme` |
| `--radius-sticker` | `12px` | code chip, avatar options, home podium | `src/shared/styles/game-shell.css` `:root` |
| `--radius-btn` | `10px` | buttons, fields, step buttons, player rows, tally/stats, info image, table card, register sheet controls | `src/shared/styles/game-shell.css` `:root` |
| Card `.card` | `20px` | Impostor word card | `src/shared/styles/game-shell.css` `.card` |
| Hub game card `.game-card` | `16px` | `rounded-ticket` → `--radius-ticket` | `src/styles/tailwind.css` `@theme`; `src/pages/index.astro` |
| Game card icon `.game-card__icon` | `10px` | `rounded-btn` icon box | `src/styles/tailwind.css` `@theme`; `src/pages/index.astro` |
| Game card CTA / badge | `8px` / `6px` | rectangular chips inside game cards (CTA `rounded-[8px]`, badge `rounded-[6px]`) | `src/pages/index.astro` |
| Custom select option / menu items | `8px` | `.cat-option`; menu container uses `--radius-btn` | `src/shared/styles/game-shell.css` `.cat-option` |
| Letter / slot | `6px` / `4px` | criteria letter, table slot | `src/shared/styles/game-shell.css` `.letter`, `.slot` |
| Pills / chips / toggles / install controls | `999px` | buttons/chips/tags/switch track/install button/sheet close/av-v1 pills | `src/shared/styles/game-shell.css`, `src/styles/global.css` |

## Shadows & glow

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--shadow` (game) | `0 10px 34px rgb(0 0 0 / 0.5)` | `--halo` fallback and general depth | `src/shared/styles/game-shell.css` `:root` |
| `--shadow` (hub) | `0 18px 40px rgb(0 0 0 / 0.45)` | `--shadow-hub`; `.install-sheet__card` alongside `--shadow-glow-v` | `src/styles/tailwind.css` `@theme` |
| `--halo` | `0 0 26px rgb(168 85 247 / 0.2), 0 12px 30px rgb(0 0 0 / 0.45)` | cards, code chip, table card, mesas, key card, cat menu | `src/shared/styles/game-shell.css` `:root` |
| `--glow-v` | `0 0 18px rgb(168 85 247 / 0.55), 0 0 44px rgb(168 85 247 / 0.3)` | violet neon glow on hover/focus/selected states and music-on; hub mirror `--shadow-glow-v` | `src/shared/styles/game-shell.css` `:root`; `src/styles/tailwind.css` `@theme` |
| `--glow-r` | `0 0 16px rgb(255 77 109 / 0.55), 0 0 36px rgb(255 77 109 / 0.3)` | primary red button | `src/shared/styles/game-shell.css` `:root` |
| `--neon` | `0 0 12px rgb(216 180 254 / 0.7), 0 0 32px rgb(168 85 247 / 0.8), 0 0 64px rgb(232 121 249 / 0.5)` | big countdown text | `src/shared/styles/game-shell.css` `:root` |
| `--neon-soft` | `0 0 10px rgb(216 180 254 / 0.55), 0 0 26px rgb(168 85 247 / 0.55)` | headings, item name, room code, card word/label, count-num, gen-text | `src/shared/styles/game-shell.css` `:root` |
| `--panel` | `linear-gradient(180deg, var(--surface-2), var(--surface))` | cards, dock, sheets, rows, code chip, panels | `src/shared/styles/game-shell.css` `:root` |

Component shadows / text glows:

| Name | Value | Source |
| --- | --- | --- |
| Button base | `0 2px 0 rgb(0 0 0 / 0.35), inset 0 1px 0 rgb(255 255 255 / 0.06)` | `src/shared/styles/game-shell.css` `.btn`, `.step-btn` |
| Button hover | `var(--glow-v)` | `src/shared/styles/game-shell.css` `.btn:hover` |
| Primary button | `var(--glow-r), inset 0 1px 0 rgb(255 255 255 / 0.2)` | `src/shared/styles/game-shell.css` `.btn.primary` |
| Primary button hover | `0 0 22px rgb(255 77 109 / 0.75), 0 0 48px rgb(255 77 109 / 0.35)` | `src/shared/styles/game-shell.css` `.btn.primary:hover` |
| Field inset | `inset 0 2px 8px rgb(0 0 0 / 0.45)` | `src/shared/styles/game-shell.css` `.field, .redeal-input` |
| Field focus | `inset 0 2px 8px rgb(0 0 0 / 0.45), var(--glow-v)` | `src/shared/styles/game-shell.css` `.field:focus-visible` |
| Word card | `var(--halo), inset 0 1px 0 rgb(255 255 255 / 0.08)`; hover `var(--glow-v), inset 0 1px 0 rgb(255 255 255 / 0.08)` | `src/shared/styles/game-shell.css` `.card` |
| Dock | `0 -12px 40px rgb(0 0 0 / 0.5), 0 -4px 28px rgb(168 85 247 / 0.35)` | `src/shared/styles/game-shell.css` `.dock` |
| Sheet (info / register) | `0 -12px 40px rgb(0 0 0 / 0.5), 0 -4px 28px rgb(168 85 247 / 0.35)` | `src/shared/styles/game-shell.css` `.info-sheet`, `.register-sheet` |
| Topbar | `0 4px 24px rgb(168 85 247 / 0.14)` | `src/shared/styles/game-shell.css` `.topbar` |
| Hub game card | `0 10px 26px rgb(0 0 0 / 0.5), inset 0 1px 0 rgb(255 255 255 / 0.06)` (hover adds `0 0 18px <game glow>, 0 14px 30px rgb(0 0 0 / 0.5)`) | `src/pages/index.astro` `.game-card` utilities |
| Install sheet card | `var(--shadow-hub), var(--shadow-glow-v)` | `src/styles/global.css` `.install-sheet__card` |
| Gold ball | `0 10px 30px rgb(247 201 72 / 0.35)` | `src/shared/styles/game-shell.css` `.gen-ball` |
| Gold icon / text glows | `rgb(247 201 72 / 0.4)` (step value), `rgb(247 201 72 / 0.5)` (urgent vote timer), `rgb(247 201 72 / 0.35)` (starter chip, gen icon shadow) | `src/shared/styles/game-shell.css` |
| Green win glow | `0 0 14px rgb(74 222 128 / 0.55)` text-shadow, `0 0 14px rgb(168 85 247 / 0.35)` chosen row / `0 0 14px rgb(168 85 247 / 0.45)` selected chip | `src/shared/styles/game-shell.css` |
| Version badge | `0 1px 2px rgb(0 0 0 / 0.6)` text-shadow | `src/styles/global.css` `.app-version` |
| Room code / countdown | `var(--neon-soft)` text-shadow / `var(--neon)` text-shadow | `src/shared/styles/game-shell.css` `.room-code`, `.countdown` |

## Motion

| Animation / transition | Duration | Easing | Notes | Source |
| --- | --- | --- | --- | --- |
| `screen-in` | `0.25s` | `ease` | translateY `8px→0`, opacity `0→1` | `src/shared/styles/game-shell.css` `.screen` |
| `row-in` | `0.22s` players / `0.25s both` tally | `ease` | translateX `-8px→0`, opacity `0→1` | `src/shared/styles/game-shell.css` `.players li`, `.tally-row` |
| `stage-glow` + `stage-fail` | `5s` / `6.7s` | `ease-in-out` / `linear` | only when motion is allowed; `.screen:not(.home):not(.subasta-game)::before` dims and blinks like a failing neon tube (Impostor only — Basta/Subasta cones are removed by the no-cone rule) | `src/shared/styles/game-shell.css` `.screen:not(.home):not(.subasta-game)::before` |
| `end-rise` | `0.38s` | `ease` | `both`; stagger: subasta-end children 2/3 `0.06s`/`0.12s`, mesas 2/3 `0.18s`/`0.24s` | `src/shared/styles/game-shell.css` `.subasta-end-main`, `.mesas` |
| `soft` | `1.6s` | `ease-in-out` | opacity `1→0.4→1`, infinite | `src/shared/styles/game-shell.css` `.pulse-soft` |
| `pop` | `0.45s` | `cubic-bezier(0.2, 1.4, 0.4, 1)` | scale `2.2→0.95→1`, opacity `0→1` | `src/shared/styles/game-shell.css` `.countdown.pulse` |
| `quiver` | `0.3s` | `ease` | ±2px translate jitter | `src/shared/styles/game-shell.css` `.count-stack.tick` |
| `blast` | `0.35s` | `ease` | scale `1→3`, opacity `1→0`, forwards | `src/shared/styles/game-shell.css` `.explode` |
| `info-slide-up` | `0.25s` | `ease-out` | translateY `100%→0` | `src/shared/styles/game-shell.css` `.info-sheet` |
| `overlay-in` | `0.2s` | `ease` | opacity `0→1` | `src/shared/styles/game-shell.css` `.register-overlay` |
| `sheet-up` | `0.25s` | `cubic-bezier(0.2, 0.9, 0.3, 1)` | translateY `100%→0` | `src/shared/styles/game-shell.css` `.register-sheet` |
| `sheet-scale` (desktop ≥640px) | `0.25s` | `cubic-bezier(0.2, 0.9, 0.3, 1)` (inherited timing, name overridden) | scale `0.95→1`, opacity `0→1` | `src/shared/styles/game-shell.css` `@media (min-width: 640px)` |
| `gen-drop` | `2.8s` | `cubic-bezier(0.3, 0.7, 0.4, 1)` | gold ball drop/bounce/pop, infinite | `src/shared/styles/game-shell.css` `.gen-ball` |
| `gen-pop` | `2.8s` | default (`ease`) | gold gavel scale/rotate reveal, infinite | `src/shared/styles/game-shell.css` `.gen-icon` |
| `home-glow` + `home-beam-fail` | `5s` / `5.6s` | `ease-in-out` / `linear` | only under no-preference; entry beam breathes and neon-fails | `src/shared/styles/game-shell.css` `.home-beam` |
| `home-neon` + `home-title-fail` | `3.4s` / `5.6s` | `ease-in-out` / `linear` | only under no-preference; home logo shadow pulses and blinks | `src/shared/styles/game-shell.css` `.home .logo` |
| `home-knock` | `2.8s` | `ease-in-out` | gavel hammer rotates −14° / 6°; transform-origin `150px 150px` | `src/shared/styles/game-shell.css` `.gavel-hammer` |
| Button transition | `0.12s` transform, `0.15s` shadow/border/opacity | `ease` | press scale `0.97` | `src/shared/styles/game-shell.css` `.btn` |
| Step button transition | `0.12s` transform, `0.15s` border/shadow | `ease` | press scale `0.95` | `src/shared/styles/game-shell.css` `.step-btn` |
| Card transition | `0.25s` transform, `0.25s` box-shadow | `cubic-bezier(0.2, 1.2, 0.4, 1)` / `ease` | hover translateY `-6px` scale `1.03` only under no-preference; active scale `0.98` | `src/shared/styles/game-shell.css` `.card` |
| Music / install / avatar / chip / field transitions | `0.15s` | `ease` | color, border-color, box-shadow, background | `src/shared/styles/game-shell.css`, `src/styles/global.css` |
| Switch `.swx` / knob | `0.2s` | default | track bg/border; knob transform/bg `1.25rem` travel | `src/shared/styles/game-shell.css` `.swx`, `.swx::after` |
| Game card (hub) | `0.15s` | `ease` | Tailwind `motion-safe:transition-[top,box-shadow,border-color]`; hover lifts the card 3px via `top` while its rotation class stays; focus outline `2px solid var(--accent-2)` offset `3px` | `src/pages/index.astro` |
| Hub entrance `fade-in-up` | `0.6s` | `ease-in-out`, fill `backwards` | Tailwind `motion-safe:animate-fade-in-up` with `animate-delay-100..500` on hero and cards; `backwards` releases the final transform so tilted cards stay sharp | `src/styles/tailwind.css` `@theme` `--animate-fade-in-up`; `src/pages/index.astro` |
| Vote timer color | `0.2s` | default | urgent gold state | `src/shared/styles/game-shell.css` `.vote-timer` |
| `rooms-ticket-in` | `0.32s` | `ease` | `both`; stagger `0.04s` on items 2–5 (`0.08s`–`0.16s`); from `translateY(10px) rotate(var(--rot))` to `rotate(var(--rot))` | `src/shared/styles/rooms.css` `.rooms-tickets__item` |
| `rooms-crear-pulse` / `subasta-cta-pulse` / `config-start-pulse` / `cartelera-pulse` | `2.8s` | `ease-in-out` | infinite CTA box-shadow ring pulse; lobby/name use `--btn-shadow` + `--pulse-1..4` tokens | `src/shared/styles/rooms.css`, `src/games/impostor/config.css`, `src/games/subasta/subasta-config.css` |
| `rooms-pulse-soft` / `cartelera-pulse-soft` / `subasta-pulse-soft` / `basta-pulse` | `1.6s` | `ease-in-out` | opacity `1→0.4→1`, infinite (live dot, waiting chip icon) | `src/shared/styles/rooms.css`, `src/games/subasta/subasta-config.css`, `src/games/subasta/subasta-game.css`, `src/games/basta/basta.css` |
| `rooms-spin` / `rooms-sk-shimmer` | `1.1s` / `1.3s` | `linear` | loader icon rotate 360°; skeleton background-position `200%→-200%` | `src/shared/styles/rooms.css` `.rooms-loading__note .ic`, `.rooms-sk` |
| `rooms-overlay-in` / `rooms-sheet-up` / `cartelera-overlay-in` / `cartelera-sheet-up` / `subasta-overlay-in` / `subasta-sheet-up` | `0.2s` / `0.25s` | `ease` / `cubic-bezier(0.2, 0.9, 0.3, 1)` | bottom-sheet overlay fade and translateY `100%→0` | `src/shared/styles/rooms.css`, `src/games/subasta/subasta-game.css` |
| `gen-deal` | `3.4s` | `cubic-bezier(0.22, 0.9, 0.3, 1)` | infinite; three `.gen-ticket` cards with `-1.15s`, `-0.55s`, `-1.75s` delays | `src/games/subasta/subasta-config.css` `.gen-ticket` |
| `basta-banner-in` / `basta-prev-in` / `subasta-toast-in` | `0.25s` / `0.22s` / `0.18s` | `ease` | banner and fresh-row entrances; toast `translateY(6px)→0` | `src/games/basta/basta.css`, `src/games/subasta/subasta-game.css` |
| Cartelera ticket hover lift | `0.15s` | `ease` | hovered ticket lifts 3px keeping `--rot`, border switches to `--gc-line`, glow `0 0 18px var(--gc-glow)`; only under `prefers-reduced-motion: no-preference` | `src/shared/styles/rooms.css`, `src/games/subasta/subasta-game.css` `motion-safe:` |

Reduced motion:
- Game (`src/shared/styles/game-shell.css` `@media (prefers-reduced-motion: reduce)`): `.screen`, `.players li`, `.tally-row` `animation: none`; `.countdown.pulse`, `.explode`, `.pulse-soft`, `.count-stack.tick` `animation: none`; `.card`, `.btn`, `.step-btn`, `.music-btn` `transition: none`; `.info-sheet`, `.register-overlay`, `.register-sheet` `animation: none`; `.gen-ball` `display: none`; `.gen-icon` becomes static, opacity 1, animation none.
- Hover lift and stage/neon animations are wrapped in `@media (prefers-reduced-motion: no-preference)`, so reduced motion never runs them.
- Hub: motion runs only through Tailwind `motion-safe:` variants, so `prefers-reduced-motion: reduce` drops `fade-in-up` entrance and the `top`/shadow hover transition while the cards keep their tilt and content.
- No stagger outside the `end-rise` and `rooms-ticket-in` reduced-motion opt-ins.
- Cartelera files each close with `@media (prefers-reduced-motion: reduce)` disabling `animation` and `transition` on their scoped subtrees (`rooms.css` `.rooms-screen *` / `.rooms-sheet-layer *` / `.name-screen *` / `.lobby-screen *`; `config.css`, `subasta-config.css`, `subasta-game.css` also cover their `::before/::after`; `basta.css` disables the banner/preview blocks).

## Cartelera de boletos

The approved visual language (artboards `design/salas/` and `design/estilo-cartelera/`) now runs through salas, nombre/avatar, lobby, Impostor config, Subasta config/game, Basta and the hub. Each screen keeps its own class prefix and loads only the file that needs it (`rooms.css` for salas/name/lobby; `config.css` for `.config-screen`; `subasta-config.css` / `subasta-game.css` for subasta; `basta.css` for `.basta-*`). Shared vocabulary: tilted ticket cards with 18px/16px `--bg` notch circles at the perforation, a 7px striped game band, dashed foot perforation `rgb(216 180 254 / 0.3)`, poster heading with gradient text fill, rotated kicker pill, and a 3-way game color family (`--accent` Impostor, `--gold` Subasta, `--accent-2` Basta).

Scoped custom properties:

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--gc` | `var(--accent)` (Impostor) / `var(--gold)` (Subasta) / `var(--accent-2)` (Basta, `var(--violet)` in the Revoltijo mode preview) | game color for ticket band, badge, stub icon, CTA | `src/shared/styles/rooms.css` `.ticket--impostor/subasta/basta`; `src/games/impostor/config.css` `.ticket`; `src/games/subasta/subasta-config.css` `.ticket--subasta`; `src/games/basta/basta.css` `.basta-preview[data-mode]` `--pc` |
| `--gc-soft` | `rgb(255 77 109 / 0.14)` / `rgb(247 201 72 / 0.14)` / `rgb(77 201 255 / 0.14)` (win skin `rgb(74 222 128 / 0.12)`) | tinted badge/stub-icon backgrounds | `src/shared/styles/rooms.css`; `src/games/impostor/config.css` `.ticket--gold/--cyan/--win`; `src/games/subasta/subasta-config.css` |
| `--gc-line` | `rgb(255 77 109 / 0.55)` / `rgb(247 201 72 / 0.55)` / `rgb(77 201 255 / 0.55)` | badge/stub borders, hover border, per-game dashed lines | `src/shared/styles/rooms.css`; `src/games/impostor/config.css`; `src/games/subasta/subasta-config.css`; `src/games/basta/basta.css` `.basta-seg-opt--revoltijo` |
| `--gc-glow` | `rgb(255 77 109 / 0.35)` / `rgb(247 201 72 / 0.35)` / `rgb(77 201 255 / 0.35)` (win `rgb(74 222 128 / 0.3)`) | hover glow and banner glow | `src/shared/styles/rooms.css`; `src/games/impostor/config.css` |
| `--gc-deep` | `var(--accent-deep)` (Impostor) / `#a97b0d` (Subasta) / `#1283b3` (Basta) | lobby CTA deep border | `src/shared/styles/rooms.css` `.screen.lobby-screen`, `[data-game="subasta"|"basta"]` |
| `--gc-btn` | `var(--accent)` / `var(--gold)` / `var(--accent-2)` | lobby primary CTA fill | `src/shared/styles/rooms.css` `.lobby-screen` |
| `--gc-btn-border` | `var(--accent-deep)` / `#a97b0d` / `#1283b3` | lobby primary CTA border | `src/shared/styles/rooms.css` `.lobby-screen` |
| `--gc-btn-shadow` | `var(--glow-r)` / `0 0 16px rgb(247 201 72 / 0.5), 0 0 36px rgb(247 201 72 / 0.28)` / `0 0 16px rgb(77 201 255 / 0.5), 0 0 36px rgb(77 201 255 / 0.28)` | lobby primary CTA shadow | `src/shared/styles/rooms.css` `.lobby-screen` |
| `--stub` | `5.2rem` (config ticket) / `4.6rem` (word ticket) | right stub column width | `src/games/impostor/config.css` `.ticket`, `.ticket--word` |
| `--stub-h` | `2.75rem` | bottom stub height (Subasta config ticket) | `src/games/subasta/subasta-config.css` `.ticket--bottom` |
| `--lv` | `var(--win)` / `#facc15` / `#f87171` | difficulty option icon color | `src/games/impostor/config.css` `.diff-opt`, `.diff-opt--medium/hard` |
| `--rot` | `-0.8deg` / `0.6deg` / `-0.5deg` / `0.8deg` / `-0.6deg` (rooms tickets); `-0.5deg` / `0.45deg` / `-0.4deg` / `0.55deg` / `-0.45deg` (player tickets); `-0.3deg` / `0.25deg` / `-0.2deg` / `0.3deg` (Subasta target rows) | ticket tilt | `src/shared/styles/rooms.css`; `src/games/subasta/subasta-game.css` `.target-list` |
| `--pulse-1` | `rgb(255 77 109 / 0.55)` / `rgb(247 201 72 / 0.5)` / `rgb(77 201 255 / 0.5)` | CTA pulse first ring color | `src/shared/styles/rooms.css` `.name-screen, .lobby-screen`, `[data-game="subasta"|"basta"]` |
| `--pulse-2` | `rgb(255 77 109 / 0.85)` / `rgb(247 201 72 / 0.8)` / `rgb(77 201 255 / 0.8)` | CTA pulse inner glow | `src/shared/styles/rooms.css` |
| `--pulse-3` | `rgb(255 77 109 / 0.45)` / `rgb(247 201 72 / 0.4)` / `rgb(77 201 255 / 0.4)` | CTA pulse outer glow | `src/shared/styles/rooms.css` |
| `--pulse-4` | `rgb(255 77 109 / 0.18)` / `rgb(247 201 72 / 0.16)` / `rgb(77 201 255 / 0.16)` | CTA pulse ring fourth stop | `src/shared/styles/rooms.css` |
| `--btn-shadow` | `var(--glow-r)` / `0 0 16px rgb(247 201 72 / 0.5), 0 0 36px rgb(247 201 72 / 0.28)` / `0 0 16px rgb(77 201 255 / 0.5), 0 0 36px rgb(77 201 255 / 0.28)` | base CTA shadow inside the pulse keyframe | `src/shared/styles/rooms.css` |
| `--av` | inline player color (`colorFor`) | `.rooms-av` avatar circle, `.player-dot .dot-core`, `.player-ticket__band` | `src/shared/styles/rooms.css`; `src/games/subasta/subasta-game.css` `.av` |
| `--x` | `-56px` / `0px` / `56px` | generating ticket deck column offset | `src/games/subasta/subasta-config.css` `.gen-ticket` |
| `--r` | `-8deg` / `0deg` / `8deg` | generating ticket deck tilt | `src/games/subasta/subasta-config.css` `.gen-ticket` |

Component rules (shared shapes; each screen scopes them under its own prefix):
- Poster heading: `clamp(2.5rem, 12.5vw, 3.1rem)` (rooms/subasta-config), `clamp(2.4rem, 11.2vw, 2.9rem)` (name), `clamp(1.65rem, 8.4vw, 2.45rem)` (Impostor config), `clamp(2.1rem, 10.5vw, 2.65rem)` (subasta game), `line-height: 0.88–0.9`, weight 900, `letter-spacing: -0.025em`, uppercase, `background: linear-gradient(95deg, var(--text) 22%, var(--lilac) 66%, var(--gc|--accent|--gold) 100%)`, `background-clip: text`, `color: transparent`. Kicker pill: `0.68rem`, 800, uppercase, `letter-spacing: 0.14em`, `1.5px solid var(--accent|--gold|--gc)`, `border-radius: 999px`, `padding: 0.25rem 0.65rem`, `transform: rotate(-2deg)`. Section title `.rooms-list__title` / `.lista-title`: `0.72rem`, 800, uppercase, `0.16em`, `--text-dim`, with a 1px gradient rule to the right.
- Ticket card: `position: relative`, `display: grid`, `grid-template-columns: minmax(0, 1fr) <stub>`, `overflow: hidden`, `border: 1.5px solid var(--surface-3)`, `border-radius: var(--radius)`, `background: var(--panel)`, `box-shadow: 0 10px 26px rgb(0 0 0 / 0.5), inset 0 1px 0 rgb(255 255 255 / 0.06)`, rotated by `--rot`. Notches are `::before/::after` `18px` circles (`16px` on the name ticket, `14px` on player tickets) in `--bg`, centered on the perforation at `left: calc(100% - <stub> - 9px)` (bottom stubs use `top: calc(100% - var(--stub-h) - 9px)` and left/right edges). The `.t-band` / `__band` is `7px` tall at the top: `repeating-linear-gradient(135deg, rgb(0 0 0 / 0.16) 0 6px, transparent 6px 12px)` over the game color, `box-shadow: 0 2px 16px var(--gc)`. The stub (`.t-stub`, `.rooms-ticket__stub`, `.lote-stub`) has `border-left: 2px dashed rgb(216 180 254 / 0.3)` and `background: rgb(0 0 0 / 0.18)` with a tabular number and uppercase micro-label. Ticket buttons use `transform: rotate(var(--rot)) scale(0.98)` on press and `outline: 2px solid var(--lilac); outline-offset: 3px` on focus.
- Game badge / state chip: `.rooms-badge` / `.t-badge` `0.7rem` 800 uppercase `0.06em`, `padding: 0.26rem 0.5rem`, `border-radius: 6px`, `var(--gc)` text, `var(--gc-soft)` background, `1.5px solid var(--gc-line)`; `.rooms-state` / `.t-state` pill `0.66rem` 800 uppercase `0.07em` with a `0.45rem` dot; open uses `--win`, locked uses `--text-dim` + dashed lock square and visible reason text.
- Giant primary CTA (`.rooms-crear`, `.cta`, `.start-btn`): full width, `min-height: 4.2–4.3rem`, `border-radius: var(--radius)`, `border: 2px solid var(--accent-deep)`, red gradient `linear-gradient(rgb(255 255 255 / 0.16), transparent), var(--accent)`, `--bg` text, `box-shadow: var(--glow-r), inset 0 1px 0 rgb(255 255 255 / 0.2)`, icon tile `2.75–2.9rem` radius `--radius-sticker` with `rgb(13 11 30 / 0.2)` fill, arrow icon pushed right; pulse keyframe `2.8s ease-in-out infinite` under `prefers-reduced-motion: no-preference`.
- Salas list (`rooms.css`): `.screen.rooms-screen` owns the viewport, `.rooms-stage` max-width `520px` scrolls with `padding: 0.2rem 1rem calc(1.4rem + var(--sab))`; `.rooms-identity` is the compact saved-identity pill row (`.player-avatar`, «Jugando como» + name, 44px `.rooms-identity__change` «Cambiar») shown only when a saved name exists, opening the name/icon screen in edit mode without joining or creating a room; `.rooms-tickets` gap `1rem`; `.rooms-ticket` stub `5.5rem`; `.rooms-av` `1.85rem` circles overlapped `-0.4rem`; `.rooms-empty` / `.rooms-error` dashed card (`2px dashed var(--line-soft)`, `rgb(0 0 0 / 0.25)`, `rotate(-0.7deg)` for empty) with a gold icon tile; `.rooms-sk-ticket` skeleton with `rooms-sk-shimmer 1.3s linear infinite`; `.rooms-sheet-layer` / `.rooms-sheet` bottom confirmation sheet (grabber, kicker, title `1.4rem` 900, room chip, actions `3.2rem`).
- Nombre/avatar (`rooms.css`): `.name-ticket` `grid-template-columns: minmax(0, 1fr) 4.2rem`, band accent, `.name-input` `1.55rem` 900 borderless inside the ticket, focus shown on `.name-ticket:focus-within` (`--lilac` border + 2px outline + `--glow-v`), stub shows `0/16`-style counter; `.name-av-sticker` `4.3rem` rotated `4deg`; error state recolors band and border to `--gold`.
- Lobby (`rooms.css`): `.game-banner` rotated `-0.5deg` with game band, rotated icon tile `-3.5deg` and gradient `.game-banner__name`; `.count-sticker` rotated `3deg` (`--win` border, green dot); `.player-ticket` grid main + `4.5rem` stub, `6px` left avatar-colored band, host ticket `rgb(247 201 72 / 0.45)` border and gold crown stub, empty ticket dashed; `.lobby-screen .waiting-chip` `min-height: 3.2rem`, dashed `--line` border, `1rem` 800; `.lobby-screen .sheet` bottom sheet with gold kicker.
- Lobby sticker identities (Objetos del juego, v2.16.1): Basta and Subasta re-skin the shared lobby identity card through `.screen.lobby-screen[data-game="basta"|"subasta"]` — `.game-banner` turns vertical (`flex-direction: column`, centered, `.game-banner__art` `148px` sticker SVG above the name), Impostor keeps the horizontal medallion row. `.game-banner__tag` is a one-line rule (`0.82rem` 600 `--text-dim`, max-width `32ch`): Basta «La letra se sortea al empezar la ronda.», Subasta «Todos tienen $20 y 4 espacios.». The inline sticker SVG (`src/shared/screens/lobby.js` `STICKER_ART`, `aria-hidden`) draws Basta's cyan notebook + letter die (A/Ñ/B on `#4dc9ff`) and Subasta's gold numbered paddle (`12`, `#f7c948`/`#a97b0d`) + sealed lot (`LOTE`, `$`). Basta's `data-game` hook adds the cyan lobby CTA family (`--gc-deep`/`--gc-btn-border` `#1283b3`, cyan pulse/`--btn-shadow`); Subasta's adds gold (`#a97b0d`).
- Impostor config (`config.css`): `.config-screen .ticket` grid `minmax(0, 1fr) var(--stub)` with notches; `.t-band`, `.t-stub-ic` (`2.6rem` rotated `3deg`), `.t-stub-num` `1.9rem` 900, `.live-count` (`min-height: 2.75rem`, `--win` background, `2px solid var(--text)` border, `--bg` text); `.ticket--word` difficulty row `.diff-opt` `2.75rem` circles with `--lv`, `[aria-checked="true"]` adds `0 0 0 2px var(--lilac)` + violet background and a `.diff-check` tick; `.prompt-field .field` `min-height: 3.4rem` left aligned, `[aria-invalid="true"]` gold border + glow; `.switch-row` `min-height: 3.1rem` with `3.2rem × 1.85rem` `.swx`; `.stepper` 3-column grid with `3.5rem` step buttons and a `.vote-field` `1.65rem` 900 gold tabular number; `.players li` `min-height: 3.1rem` `rgb(0 0 0 / 0.3)` rows; `.start-btn` `3.9rem` giant CTA with `.start-ic` `2.75rem`.
- Subasta config (`subasta-config.css`): `.ticket--bottom` bottom stub (`--stub-h: 2.75rem`) with side notches and dashed top perforation; `.tema-input` `min-height: 3.25rem`, `1.15rem` 700 left aligned; `.ejemplos .chip` `min-height: 2.75rem` pill; `.ticket.is-error` gold border + `0 0 20px rgb(247 201 72 / 0.16)`; `.rules` dashed rotated `-0.6deg` reminder with `.rules-ic` gold tile rotated `3deg`; `.sealed-lot` dashed `--radius-sticker` ticket with diagonal stripes and blurred placeholder; `.cta` `4.2rem` giant CTA; `.gen-overlay--catalog` reveals three `.gen-ticket` cards (`gen-deal 3.4s cubic-bezier(0.22, 0.9, 0.3, 1) infinite` with `-1.15s` / `-0.55s` / `-1.75s` delays).
- Subasta in-game (`subasta-game.css`): `.screen.subasta-game` owns the viewport; `.toques` pill (`1 toque` hint, `--rec` gold variant); `.theme` cyan-tinted `--radius-sticker` strip rotated `-0.5deg` (`--compact` variant); `.lote` ticket grid `minmax(0, 1fr) 5.4rem` rotated `-0.6deg` with gold band, `.stub-gavel`, `.live-price` inline stepper (`.inline-step` `2.75rem`, `.live-value` `2.35rem` 900 gold) and dashed separators; `.target-row` tilted `--radius` rows (`aria-pressed="true"` gold border + `0 0 16px rgb(247 201 72 / 0.35)`, disabled dashed); `.mr-left strong` `--win` (`.is-over` gold); `.mini` pills `rgb(168 85 247 / 0.2)` (`.mini--auto` gold); `.toast` and `.sheet` motion only under `no-preference`.
- Basta (`basta.css`): `.basta-topbar` grid with `.basta-clock` (urgent gold), `.basta-stamp` `4.9rem` tilted `-4deg` gold letter tile, `.basta-banner` gold (never red) warning, `.basta-hoja` ruled notebook sheet without a red margin line, `.basta-row` / `.basta-answer` cells, `.basta-seg-opt` segmented mode radios (`--revoltijo` violet `--gc-line/--gc-soft`), `.basta-preview` (`--pc` cyan/violet), `.basta-start-btn` `3.9rem` giant CTA.
- Reduced motion: every cartelera file wraps its animations and hover lifts in `@media (prefers-reduced-motion: no-preference)` and disables all animation/transition under `@media (prefers-reduced-motion: reduce)` (`.rooms-screen *`, `.config-screen *`, `.subasta-config-screen *`, `.subasta-game *`, etc.).

## Impostor «Mansión Clue» theme

Chosen direction from `design/rediseno-impostor/06..10` (board-game mystery envelope over the dark violet base). Implemented as a scoped layer in `src/games/impostor/mansion-clue.css`, loaded only by the Impostor page (`src/games/impostor/main.js`), never by Subasta or Basta. Every screen roots the hook `data-game="impostor"`: the shared game home (`src/shared/screens/home.js`, set from the active game), shared lobby (`src/shared/screens/lobby.js`, already `data-game`), config, countdown, card and result. Shared home/lobby get no Impostor markup or copy when `data-game` is `subasta`: Subasta keeps its own banner, host tag, «Eres el host» kicker and 1-column player tickets untouched.

Motifs and rules (all prefixed by `[data-game="impostor"]` or `.screen.<name>[data-game="impostor"]`):
- **Mansion stage**: screen background `radial-gradient(660px 360px at 50% -8%, rgb(247 201 72 / 0.12), transparent 62%), radial-gradient(1000px 520px at 50% -12%, rgb(168 85 247 / 0.22), transparent 62%), radial-gradient(800px 400px at 85% 112%, rgb(232 121 249 / 0.08), transparent 55%), linear-gradient(180deg, #14102c 0%, var(--bg) 58%, #0a0818 100%)`; `::before` diagonal wallpaper (`repeating-linear-gradient` 45° / -45° violet lines, masked from 42% down); `::after` bottom vignette `radial-gradient(120% 92% at 50% 42%, transparent 54%, rgb(0 0 0 / 0.5) 100%)`.
- **Gold ornament divider** `.orn`: flex centered, `0.75rem` tall, 1px gold gradient lines on both sides of a rotated `0.4rem` gold diamond `i`; used in config, card, result and countdown heads and inside the lobby plaque.
- **Lobby plaque + medallion**: `.game-banner` becomes a centered rotated `-0.35deg` plaque; `.medallion` swaps the square icon tile for a `3.2rem` circle with gold ring and red/violet radial fill; `1.85rem` gradient `.game-banner__name`; the host/guest kicker is removed on Impostor; `.count-sticker` becomes the inline green stamp (`1.5px solid var(--win)`, pill, mono `0.64rem`).
- **Suspect cards**: `.ticket-rows` becomes a 2-column grid of actual players only (no placeholder slots); `.player-ticket` cards stack vertically with a 6px top avatar-colored striped band, `2.6rem` avatar, centered name and a gold `.suspect-pip` diamond (`0.32rem`, rotated 45°). The host row keeps its crown icon and gold border with no «Host» pill; normal rows drop the sr-only «Jugador» tag. The `.count-sticker` pill shows capacity once as `N / 10 en sala`.
- **Envelopes**: `.ticket`, `.card-ticket` and result/countdown tickets switch to a bottom stub (`--stub-h: 3.1rem`, notch circles at the left/right of the perforation, dashed top border, horizontal stub row). The face-down card renders `.env` (violet envelope with triangular flap and line) + `.env-seal` (`3.2rem` deep-red wax seal with double gold ring and glow), removed when revealed. The card-loading deal placeholder is a centered `min(100%, 20rem)` ticket with the contained `.env`/`.env-seal` and a `Repartiendo cartas…` label (never a full-width striped band).
- **Home cartelera**: centered poster head (`.rooms-head` — kicker and subtitle only since v2.17.0, no `h1.rooms-heading`), gold-bordered `.rooms-identity` credential, bottom-stub `.rooms-ticket` envelopes (`rooms-count` + `rooms-players-label` left, `Entrar`/lock right) and centered «Toca para entrar» section title with gold lines. Ticket mini-avatars show each player's chosen gallery icon over their color circle (a blank colored circle when no icon was picked; no initial letters).
- **Config**: centered head with `.orn` and green `.live-count` stamp; word/impostor tickets use the bottom stub; players become compact 2-column suspect cards with a 5px accent band.
- **Carta & resultado**: envelope face-down → revealed card with the SAME structure and height for crew and impostor: label `.t-title` «Tu palabra», main line `.word` (`2.9rem` 900, the word or «IMPOSTOR»), `.eye-btn` in the same slot, then the bottom stub. The explanatory helper lives outside the card in `.card-helper` (reserved `1.2em` line, empty face-down) and `.card-companions` sits beside it with the same reserved height. No role-specific class, mask glyph, glow or accent. Result keeps the accused card row with `1.5px solid rgb(247 201 72 / 0.45)` gold border and mono stat labels.
- **Impostor copy without «host»**: player-visible Impostor copy never mentions host. Impostor lobby host sees both «Iniciar partida» (primary, `aria-disabled` until a valid config and 3+ players are in; an empty room auto-saves the default config with the host's last used theme or the first quick chip) and the secondary compact «Configurar · <tema>» (no «Eres el host» banner, no «Host» pill, no host in the sr-only status). The config screen's primary action is «Iniciar partida» too (same start-round flow and player minimum); «Volver» saves valid edits and returns to the lobby. Subasta lobby keeps its single «Configurar partida» CTA. Lobby guest waits with «Esperando a que empiece la partida…» (no «En espera» kicker) and the closed-room dialog says «La sala se cerró.» (the waiting chip is cleared). Card guest keeps «El impostor se revela pronto»; result guest waits with «Esperando la siguiente ronda…»; a redeal countdown says «Cambiando la palabra…». Host-only action labels («Configurar partida», «Revelar impostor», «Jugar otra ronda») stay. Subasta keeps its own host wording and «Esperando al host…».
- **Lobby actions**: `.lobby-actions` stacks the giant primary `Iniciar partida` and compact secondary `Configurar · <tema>` (`min-height: 2.75rem`, both 44px+ and 360px-safe; the theme part is muted `0.78rem` and truncates with ellipsis inside the button); the primary uses `aria-disabled="true"` (not `disabled`) so tapping it can explain the blocker (missing players, missing theme, too many impostors) and highlight `Configurar` with `.is-highlight`. On the config screen the giant `.start-btn` also reads «Iniciar partida», uses `aria-disabled="true"` with the same missing-players hint, saves then starts through the shared start-round flow.
- **Motion/accessibility**: reduced-motion block disables all animation/transition inside `[data-game="impostor"]`; 360px tweaks tighten suspect card paddings and ticket stubs; all interactive targets keep the shared 44px minimums and visible lilac focus outline.

## Component rules

### Icons
- Lucide SVG only, no emoji anywhere. Raw lucide SVGs carry `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`.
- `.ic` `1.25em`, flex none; `.ic-inline` `1.1em`, `vertical-align: -0.18em`.
- Accent icons: `.crown-gold` `--gold`; `.check-green` `--win`; `.dim` opacity `0.35`; `.card-eye` / `.card-glyph` `2.5em`; `.verdict-glyph` `2.2em`.

### Topbar `.topbar`
- Fixed top edge, flex, align center, gap `0.5rem`; padding `var(--sat) max(1rem, env(safe-area-inset-left)) 0.5rem`; background `rgb(13 11 30 / 0.88)`, `backdrop-filter: blur(8px)`; border-bottom `1px solid var(--line-soft)`; shadow `0 4px 24px rgb(168 85 247 / 0.14)`; `z-index: 10`; `pointer-events: none`, children auto.
- Back action is `.btn.ghost.back` inside the bar (never a floating naked arrow); on room screens it is `Salir de la sala` with the Lucide `log-out` icon, on hub returns (`Juegos`) it is `Juegos` with the Lucide `arrow-left` icon, and host config keeps `Volver` back to the lobby.
- `.topbar .topbar-title`: uppercase, ellipsis, weight 800.
- `.topbar .topbar-code`: monospace, `letter-spacing: 0.2em`, `--lilac`, text-shadow `0 0 12px rgb(168 85 247 / 0.7)`, pushed right; music follows with `0.4rem` margin.
- `.topbar > .music-btn` gets `margin-left: auto` when no code precedes it.

### Music button `.music-btn`
- Round `2.75rem × 2.75rem`, padding 0, radius 50%, `border: 1.5px solid var(--line-soft)` in the game CSS (`rgb(168 85 247 / 0.4)` in `global.css` for the hub), background `rgb(0 0 0 / 0.35)`, color `--text-dim` in the game CSS (`--color-text-dim` in the hub).
- Both volume-on/off icons are in the DOM; CSS shows `.music-btn__on` only when `aria-pressed="true"`; off `display: none`; icons `1.25rem`.
- Hover: `--text` + `--lilac` border. On: `--lilac` text, `--violet` border, `rgb(168 85 247 / 0.18)` background, `--glow-v`. Focus-visible: `2px solid var(--lilac)` offset 2px.
- In the hub header it sits at the right edge; in the game topbar it is the rightmost control. `.countdown-music` positions it absolute at `top: 0.9rem; right: 0.9rem`.

### Buttons `.btn`
- Inline-flex, center, gap `0.55rem`, min-height `3.1rem`, padding `0.8rem 1.25rem`, radius `var(--radius-btn)` (10px), border `1.5px solid var(--line)`, background `linear-gradient(rgb(255 255 255 / 0.05), rgb(0 0 0 / 0.12)), var(--surface)`, color `--text`, font `1.05rem` weight 700, button shadow.
- Hover: border `--lilac`, `box-shadow: var(--glow-v)`. Active: `transform: scale(0.97)`. Focus-visible: `2px solid var(--lilac)` offset 2px. Disabled: opacity `0.45`, `cursor: not-allowed`, no shadow.
- `.btn.primary`: red gradient `linear-gradient(rgb(255 255 255 / 0.16), transparent), var(--accent)`, border `--accent-deep`, color `--bg`, shadow `var(--glow-r), inset 0 1px 0 rgb(255 255 255 / 0.2)`. Hover: border `--accent`, stronger red glow `0 0 22px rgb(255 77 109 / 0.75), 0 0 48px rgb(255 77 109 / 0.35)`.
- `.btn.ghost`: transparent background/border, no shadow; hover adds `1.5px solid var(--line)`. `.btn.ghost.back`: `--lilac` text, padding `0.55rem 0.85rem`, `0.95rem`, min-height `2.8rem`; hover `--text` + violet text-shadow `0 0 12px rgb(168 85 247 / 0.8)`.
- `.btn > .ic:first-child` is `1.3em`.
- `.btn.vote-btn`: left-justified, padding-inline `1.2rem`; `.chosen` gets `--lilac` border, violet gradient background, `--glow-v`. `.btn.ghost.vote-btn.skip-btn` is the ghost skip action.

### Hub «Instalar» button `.install-btn`
- Topbar pill inside `.hub-actions`, immediately left of the round `.music-btn` speaker. Authored as Tailwind utilities in `src/layouts/Layout.astro`: inline-flex centered, `flex: none`, `gap: 0.4rem`, `height: 2.75rem` (`h-11`, matching the 44px speaker), `padding: 0 0.9rem`, `border-radius: 999px`, `border: 1.5px solid rgb(168 85 247 / 0.5)`, background `rgb(168 85 247 / 0.1)`, color `--lilac`, `0.82rem` weight 700, `letter-spacing: 0.04em`, nowrap, `transition-[color,border-color,box-shadow] 150ms`.
- Hover: `--text`, border `--lilac`, `shadow-glow-v`. Focus-visible: `outline: 2px solid var(--lilac); outline-offset: 2px`. At `≤360px` the pill becomes icon-only (`max-[360px]:w-11`, `padding: 0`, `.install-btn__label` hidden) while keeping its `aria-label`.
- Markup renders the Lucide `download` icon inside `.install-btn__icon` (`inline-flex; color: currentColor;`; svg `1.05rem`) followed by the label «Instalar» and `aria-label="Instalar app"`. The button starts with the `hidden` attribute; `src/shared/install-prompt.js` reveals it when Chrome fires `beforeinstallprompt` (deferred prompt captured) or on iOS Safari (share-sheet hint); installed/standalone hides it.

### iOS install sheet `.install-sheet`
- Fixed overlay `inset: 0`, `z-index: 40`, grid `place-items: end center`, padding `1rem 1rem calc(var(--sab) + 1rem)`, background `rgb(13 11 30 / 0.72)`, `backdrop-filter: blur(6px)`.
- `.install-sheet__card`: width `min(100%, 24rem)`, grid centered, gap `0.85rem`, padding `1.35rem 1.25rem 1.2rem`, radius `var(--radius-hub)` (18px), border `1.5px solid var(--color-violet)`, background `linear-gradient(160deg, var(--color-surface-2), var(--color-surface))`, shadow `var(--shadow-hub), var(--shadow-glow-v)`, centered text.
- `.install-sheet__icon`: `3rem` circle, `--color-lilac` color, `rgb(168 85 247 / 0.16)` background; contains the Lucide `share` SVG (`1.5rem`). `.install-sheet__text`: exact string `Toca Compartir y luego "Agregar a inicio"`. `.install-sheet__close`: min-height `2.75rem`, padding `0.55rem 1.2rem`, radius `999px`, border `1.5px solid rgb(168 85 247 / 0.5)`, transparent background, `--color-lilac`, `0.85rem` weight 700; hover `--color-text` + `--color-lilac` border; focus-visible lilac 2px offset 2px. Label «Cerrar».
- The sheet is a labeled modal dialog (`role="dialog"`, `aria-modal="true"`, `aria-label="Instalar Migthy Games"`); tapping the backdrop or Escape closes it, and dismissal hides the button.

### Stage and dock layout `.screen.has-dock` / `.stage` / `.dock`
- `.screen` is a flex column, centered, gap `1rem`, min-height `var(--app-h, 100dvh)`, padding `var(--topbar-h) 1.5rem calc(2rem + var(--sab))`; `.screen.has-dock` owns exactly the viewport height (`height: var(--app-h, 100dvh); min-height: 0; justify-content: flex-start; gap: 0; padding: var(--topbar-h) 0 0; overflow: hidden`).
- `.has-dock > .stage`: flex `1 1 auto`, min-height 0, width 100%, max-width `520px`, flex column, gap `1rem`, padding `0.75rem 1.5rem 1rem`, `overflow-y: auto; overscroll-behavior: contain`. Children `flex: none`; first child `margin-top: auto`, last `margin-bottom: auto` (group centers while it fits, then scrolls without pushing the dock).
- `.dock`: relative, `z-index: 2`, flex none, width 100%, max-width `520px`, grid gap `0.75rem`, justify-items center, padding `1rem 1.25rem calc(0.75rem + max(0.75rem, var(--sab)))`, background `var(--panel)`, border-top `1px solid var(--violet)`, radius `var(--radius) var(--radius) 0 0`, shadow `0 -12px 40px rgb(0 0 0 / 0.5), 0 -4px 28px rgb(168 85 247 / 0.35)`. `.dock > .btn` is full width, min-height `3.25rem`; `.dock .start-hint:empty` hidden.
- At ≥760px `.dock` becomes a rounded panel: radius `var(--radius)`, `margin-bottom: 2.5rem`, border `1px solid var(--line)`.
- At ≤700px height the dock tightens (gap `0.55rem`, padding `0.7rem 1.1rem calc(0.4rem + max(0.75rem, var(--sab)))`, buttons `3rem`); at ≤560px height buttons `2.9rem`. At ≤360px width screen padding-inline `1rem`, stage `1rem`, has-dock screen padding-inline `0`.
- Home entry uses the same idea with `.home-dock` (same panel, padding, border, shadow; desktop radius + margin-bottom + border `var(--surface-3)`).

### Home entry
- `.screen.home`: height `var(--app-h, 100dvh)`, `justify-content: space-between`, padding-top `var(--topbar-h)`, overflow hidden; `--home-art: clamp(4rem, 30dvh, 17rem)`; violet radial background `radial-gradient(ellipse 70% 38% at 50% 58%, rgb(168 85 247 / 0.34), transparent 70%)`.
- `.home-stage`: same max-width/padding/scroll language as `.stage`, gap `clamp(0.4rem, 1.5dvh, 0.9rem)`; `.home-art-wrap` `min(76%, var(--home-art))`, aspect 1; `.home-art` drop-shadow `0 0 22px rgb(168 85 247 / 0.6)` + `0 18px 24px rgb(0 0 0 / 0.55)`; `.home-mask` 70% size, `--lilac`.
- `.home .logo` is neon text (see Typography). `.home .tagline` max-width `30ch`, `1.1rem` (`1.25rem` ≥760px), bold span in `--lilac` with glow. `.home-rules` / `.rules-chip` / `.rules-slots` show the $20 + four-slot Subasta rule: chip min-width `3.2rem`, height `2rem`, pill, `--lilac`, violet ring/glow; slots `14px` violet squares radius `4px`.
- `.home .actions`: row flex with wrap, gap `0.65rem`; primary button `flex-grow: 1.35`, buttons min-height `3.25rem`, violet border; labels never wrap (`span { white-space: nowrap }`).

### Hub header `.hub-header`
- Sticky top 0, `z-index: 10`, flex space-between, `flex-wrap: nowrap`, gap `1rem`, padding `0.9rem 1.25rem` (`px-5 py-[0.9rem]`), background `rgb(13 11 30 / 0.72)`, `backdrop-filter: blur(12px)`, border-bottom `1px solid rgb(244 242 255 / 0.08)` (Tailwind utilities in `src/layouts/Layout.astro`).
- `.hub-brand`: inline-flex, `min-width: 0`, gap `0.6rem`, `--text`, weight 800, uppercase, `letter-spacing: 0.1em`, `0.8rem`; `.hub-brand__name` truncates with ellipsis; `.hub-brand__mark` color `--accent`, svg `1.4em`.
- `.hub-actions`: flex row, `flex: none`, gap `0.5rem`, `margin-left: auto`; holds the install pill immediately left of the music button. Brand + pill + speaker stay on one row at 320 and 390 wide.

### Hub hero `.hero`
- Left-aligned editorial block: `px-[0.1rem] pt-[0.2rem]`, gap `0.4rem`; `.kicker` rotated pill (accent); `.hero__title` gradient text `95deg` from `--text` 22% via `--lilac` 66% to `--accent`; `.hero__sub` dim `0.95rem` 600, max-width `34rem`, `rotate(-0.6deg)` (Tailwind utilities in `src/pages/index.astro`).
- Hub `<main>` max-width `720px`, margin auto, `px-4 pt-[0.15rem] pb-[calc(2rem+var(--sab))]`, gap `0.85rem`.

### Hub game cards `.games` / `.game-card`
- `.games` section `mt-[0.15rem]`, gap `0.75rem`; `.games__title` uppercase dim with 1px gradient rule after; cards stack in a single column gap `0.85rem` in the hub `main` (no ≥640px 2-column grid in the current page).
- `.game-card` is a ticket, same family as the salas tickets: grid `minmax(0, 1fr) 5.2rem`, `overflow: hidden`, `rounded-ticket` (16px), `border: 1.5px solid var(--surface-3)`, `background: linear-gradient(180deg, var(--surface-2), var(--surface))`, `box-shadow: 0 10px 26px rgb(0 0 0 / 0.5), inset 0 1px 0 rgb(255 255 255 / 0.06)`, `18px` notch circles (`before`/`after`) at `left: calc(100% - 5.2rem - 9px)` in `--bg`.
- Playable card order: Basta (cyan `--accent-2`) → Impostor (red `--accent`) → Subasta (gold `--gold`). Card rotations: child 1 (Basta) `rotate(-0.5deg)`, child 2 (Impostor) `rotate(-0.8deg)`, child 3 (Subasta) `rotate(0.6deg)`, fourth (soon) `rotate(0.8deg)`. Linked cards hover lift 3px with `motion-safe:hover:-top-[3px]` while keeping rotation, border shifts to the game `--gc-line`, and `a.game-card:focus-visible` uses `outline: 2px solid var(--accent-2); outline-offset: 3px`.
- Game band: 7px top bar `repeating-linear-gradient(135deg, rgb(0 0 0 / 0.16) 0 6px, transparent 6px 12px)` over the game color (`--accent` / `--gold` / `--accent-2`) with `0 2px 16px <game color>` shadow. Icon tile: `2.35rem` `rounded-btn` box with `1.5px` game-line border, `rgb(<game> / 0.14)` background and `1.3rem` icon.
- Card title `1.4rem` 900 uppercase `line-height: 0.95` `text-shadow-neon-soft`; description `0.8rem` `--text-dim`; CTA «Jugar» `0.64rem` 900 uppercase `0.04em` on game color with `--bg` text, radius `8px`, glow shadow.
- `.game-card--soon`: `opacity: 0.62`, `pointer-events: none`, `aria-disabled="true"`; grey band (`--surface-3`), grey icon tile `rgb(244 242 255 / 0.06)`, badge «Próximamente» `0.64rem` 800 uppercase dashed `rgb(244 242 255 / 0.14)` border radius `6px`.

### Version badge `.app-version`
- Fixed bottom center, `left: 50%`, `bottom: calc(var(--sab) + 0.0625rem)`, `transform: translateX(-50%)`, `z-index: 3`, `pointer-events: none`, `user-select: none`, mono `ui-monospace, SFMono-Regular, Menlo, monospace`, `0.625rem`, `line-height: 1`, `letter-spacing: 0.04em`, `--text-dim`, nowrap, text-shadow `0 1px 2px rgb(0 0 0 / 0.6)`. At ≤700px height: `bottom: var(--sab)`, `0.5rem`, `line-height: 0.7`.
- Text is `v<package.json version>` — currently `v2.17.0` — and the node is `aria-hidden`, non-interactive, mounted once on `body` by `src/shared/app-version.js`; both hub layout and game UI mount it.

### Avatars
- `.player-dot`: inline-block `0.6rem` circle, margin-right `0.4rem`, vertical-align middle, ring `0 0 0 2px rgb(255 255 255 / 0.08)`. Color comes from `colorFor(player.id)` over the 8-color palette in `src/shared/avatar.js`.
- `.player-avatar`: inline-flex center, flex none `1.5rem × 1.5rem` circle, vertical-align middle, background `radial-gradient(circle at 50% 30%, rgb(232 121 249 / 0.32), rgb(168 85 247 / 0.14))`, border `1px solid var(--line-soft)`, shadow `0 0 10px rgb(168 85 247 / 0.4)`; `.avatar-ic` `1rem`, `--lilac`.
- Name-screen gallery: `.avatar-grid` 4 columns gap `0.5rem`, width `min(100%, 18rem)` (≥520px: 8 columns, width `min(100%, 22rem)`); `.avatar-opt` center, min `2.75rem` square, padding `0.4rem`, radius `var(--radius-sticker)`, border `1.5px solid var(--line-soft)`, background `rgb(0 0 0 / 0.35)`, color `--lilac`; icon `1.4rem`; hover border `--line` + `0 0 12px rgb(168 85 247 / 0.35)`; `[aria-checked="true"]` `--lilac` border, `--text` text, violet gradient `var(--surface-2)`, `--glow-v`; focus-visible lilac 2px offset 2px.
- Gallery includes 16 lucide ids: `cat`, `dog`, `rabbit`, `ghost`, `skull`, `crown`, `flame`, `star`, `heart`, `rocket`, `gamepad-2`, `music`, `pizza`, `cherry`, `zap`, `moon`. Players without a valid avatar keep the colored dot. `.mesa-head .player-avatar` grows to `2.4rem` with `1.3rem` icon; `.mesa-head .player-dot` grows to `1rem` with no margin.

### Status and notice lines (gold / lilac, never red)
- `.status-line`, `.redeal-error`: `margin: 0`, min-height `1.2em`, `0.88rem`, color `--gold`, flex centered gap `0.35rem`, text-align center; `.redeal-error[hidden] { display: none }`. Used for home notices like «El host salió de la sala.», name errors, Subasta end notes («No se pudo volver a la sala. Intenta de nuevo.»), and the Subasta config error.
- `.vote-error`: `--gold` text, border-color `rgb(247 201 72 / 0.5)` (pill keeps `.waiting-chip` shape).
- `.hint.warn`: `--gold`; `.fld .hint.warn` `0.85rem`, margin 0, padding-left `0.3rem`. Used for config impostor warnings.
- `.start-hint`: centered `0.85rem` `--text-dim`, min-height `1.2em`, gap `0.35rem`; serves as the dock explanation (e.g. «Faltan 2 jugadores para empezar»).
- Lilac notices/status use `--lilac`: `.waiting-chip`, `.player-count-badge` (pill, background `rgb(0 0 0 / 0.35)`, border `1px solid var(--line-soft)`), `.countdown-label`, `.redeal-sub` (`0.9rem` weight 600), `.card-companions` (`0.8rem`), `.info-src` (`0.8rem`), `.public-room-count` (`0.8rem`, tabular-nums, right aligned), `.count-num`.
- No error or notice class uses `--accent` red or `--magenta`; red is reserved for primary actions/logo, magenta for semantic lose/danger/money-out/lever danger.

### Fields, selects, switches, chips
- `.field`, `.redeal-input`: width `min(100%, 20rem)`, padding `0.95rem 1rem`, min-height `3.1rem`, radius `var(--radius-btn)`, border `1.5px solid var(--line-soft)`, background `rgb(0 0 0 / 0.4)`, color `--text`, `1.1rem`, centered, inset shadow `inset 0 2px 8px rgb(0 0 0 / 0.45)`. Placeholder `--text-dim`. Focus-visible: `2px solid var(--lilac)` offset 2px, border `--lilac`, glow `--glow-v` + inset. `.redeal-input` width 100%, `1rem`, left aligned. `.field.code` `2rem`, `letter-spacing: 0.3em`.
- `.public` switch: flex center, gap `0.7rem`, width `min(100%, 22rem)`, min-height `2.75rem`, `0.95rem`, `--text-dim`; hidden native input. `.swx` track `3rem × 1.7rem`, pill, background `rgb(0 0 0 / 0.4)`, border `1px solid var(--line)`; `::after` knob `1.25rem`, `--text-dim`. Checked: background `rgb(168 85 247 / 0.35)`, border `--lilac`, shadow `0 0 14px rgb(168 85 247 / 0.5)`; knob translates `1.25rem` and turns `--lilac`. Focus-visible outline lilac 2px offset 2px. Icons inside switch are `--lilac`.
- `.cat-chip`, `.player-chip`: inline-flex, center, gap `0.45rem`, padding `0.55rem 0.9rem`, min-height `2.8rem`, pill, border `1.5px solid var(--line-soft)`, background `rgb(0 0 0 / 0.35)`, `--text-dim`, `0.94rem` weight 600, transition border/color/background/shadow `0.15s`. Hover: `--text`, border `--lilac`. Pressed/selected (`[aria-pressed="true"]`, `.player-chip.selected`): `--text`, `--lilac` border, `rgb(168 85 247 / 0.22)` background, shadow `0 0 14px rgb(168 85 247 / 0.45), inset 0 0 0 1px rgb(216 180 254 / 0.25)`. Disabled `opacity: 0.4`. `.cat-chip .ic-inline` `1em`; `.player-chip-full` `0.75rem`, margin-left `0.3rem`, opacity `0.7`.
- Level dots: `.level-dot` `0.7rem` circle with `var(--dot, #888)`; easy `#4ade80`, medium `#facc15`, hard `#f87171`.
- `.lever`: flex stretch, gap `0.55rem`; `.lever-btn` flex 1, height `3.4rem`, radius `var(--radius-btn)`, `--lilac`, border `1.5px solid var(--line-soft)`, background `rgb(0 0 0 / 0.35)`; hover `--text` + lilac + `--glow-v`. `.lever-gauge` flex `2.2`, border `1px solid var(--violet)`, background `rgb(0 0 0 / 0.4)`, inset shadow `0 0 14px rgb(168 85 247 / 0.25)`, `1.6rem` weight 800 tabular-nums `letter-spacing: 0.08em`, `--neon-soft`; `.danger` color + border `--magenta`.
- Custom select `.cat-select`: width 100%, flex, gap `0.6rem`, padding `0.7rem 0.9rem`, min-height `2.9rem`, radius `var(--radius-btn)`, border `1.5px solid var(--line-soft)`, background `rgb(0 0 0 / 0.4)`, `1rem`; hover border `--lilac`; `.caret` `0.5rem` rotated 45°, flips `-135°` when expanded. `.cat-menu` absolute, top `calc(100% + 0.35rem)`, grid, max-height `16rem`, overflow auto, padding `0.3rem`, radius `var(--radius-btn)`, border `1px solid var(--violet)`, background `--surface-2`, shadow `--halo`. `.cat-option` flex, gap `0.55rem`, padding `0.6rem 0.7rem`, min-height `2.75rem`, radius `8px`, transparent, `--text-dim`, `0.97rem`; hover/focus `rgb(168 85 247 / 0.16)` + `--text`; selected `rgb(168 85 247 / 0.28)` + `--text`.
- `.divider`: flex center, gap `0.75rem`, width `min(100%, 20rem)`, `--text-dim`; before/after 1px gradient lines through `--line`; text `0.85rem`.
- `.players`: list, flex column, gap `0.5rem`, width `min(100%, 20rem)`; rows `var(--panel)`, border `1px solid var(--line-soft)`, radius `var(--radius-btn)`, padding `0.65rem 1rem`, `row-in 0.22s ease`; `.compact li` padding `0.45rem 0.8rem`, `0.95rem`. `.rail-crew .you` ml auto pill `0.72rem` `--lilac` border `--line`.

### Cards
- Impostor word card `.card`: width `min(72vw, 16rem)`, aspect-ratio `2.5 / 3.5`, radius `20px`, background `var(--panel)`, border `1.5px solid var(--violet)`, shadow `var(--halo), inset 0 1px 0 rgb(255 255 255 / 0.08)`, grid centered, gap `0.4rem`, cursor pointer, transition transform `0.25s cubic-bezier(0.2, 1.2, 0.4, 1), box-shadow 0.25s ease`.
- `.card.face-down`: repeating diagonal violet stripes `repeating-linear-gradient(45deg, rgb(168 85 247 / 0.06) 0 10px, transparent 10px 20px)` over `var(--panel)`. `.revealed` / `.card.card-revealed`: `135deg` white stripes `rgb(255 255 255 / 0.03) 0 12px, transparent 12px 24px` over `var(--panel)`; revealed cursor zoom-out.
- Hover (motion allowed): `translateY(-6px) scale(1.03)`, shadow `var(--glow-v), inset 0 1px 0 rgb(255 255 255 / 0.08)`. Active `scale(0.98)`; focus-visible lilac outline offset 2px.
- The crew and impostor cards must have identical structure, dimensions and typography — same frame, glow, border, label, `.word`, `.eye-btn` and stub; only the text differs. `.word` is `2.9rem` 900 `--neon-soft` in the Impostor card (base `.card .word` `1.9rem`); `.tap-hint` `--lilac` `0.9rem`; `.card-helper` centered `0.8rem` `--text-dim` outside the card with reserved `min-height: 1.2em`; `.card-companions` lilac `0.8rem` next to it with the same reserved height. No `.impostor-label`/`.card-sub`/`.card-glyph` in the card.
- `.card-loading { margin: auto }`. `.card-screen` uses `.screen.has-dock`.

### Countdown
- `.count-stack` grid centered gap `1rem`; `.countdown-label` uppercase lilac `0.9rem`; `.countdown` `clamp(7rem, 42vw, 13rem)`, weight 900, `--text` (not red), tabular-nums, line-height 1, `text-shadow: var(--neon)`.
- `.countdown.pulse` runs `pop`; `.count-stack.tick` runs `quiver`; `.explode` runs `blast`. `.countdown-music` positions the music button top-right.

### Vote and result
- `.vote-body`: flex column centered gap `1rem`, width 100%. `.vote-list` same as `.actions`: flex column gap `0.8rem`, width `min(100%, 20rem)`. `.vote-btn` left aligned; `.chosen` lilac border + violet gradient + `--glow-v`.
- `.waiting-chip` pill flex center gap `0.5rem`, `--lilac`, `rgb(0 0 0 / 0.35)` bg, `--line-soft` border, padding `0.45rem 1rem`, `0.95rem`. `.wait-missing` `0.95rem`; `.vote-timer` tabular-nums weight 600, `.urgent` `--gold` + `text-shadow: 0 0 12px rgb(247 201 72 / 0.5)`.
- `.result`: flex column gap `1rem` centered, width `min(100%, 22rem)`. `.verdict`: flex center gap `0.8rem`, `--lilac`; `h3` `1.5rem` uppercase `letter-spacing: 0.08em` `--neon-soft`; `.win` `--win` with `text-shadow: 0 0 14px rgb(74 222 128 / 0.55)`; `.lose` `--magenta`.
- `.verdict-detail` `--text` centered; `.verdict-kicker` `--text-dim` centered. `.tally` flex column gap `0.4rem` width 100%; `.tally-row` `var(--panel)`, border `--line-soft`, radius `var(--radius-btn)`, padding `0.55rem 1rem`, `row-in 0.25s ease both`; `.me` lilac border + `0 0 14px rgb(168 85 247 / 0.35)`; `.tally-count` lilac tabular-nums; `.tally-title` `0.75rem` 700 uppercase `0.12em` dim; `.tally-name` inline-flex gap `0.45rem`. `.stats` background `rgb(0 0 0 / 0.3)`, border `--line-soft`, radius `var(--radius-btn)`, padding `0.7rem 0.9rem`, grid gap `0.4rem`, margin-top `0.4rem`; `.stat-label` dim `0.85rem`; `.stat-value` `--text` weight 700. `.result-actions` flex column gap `0.6rem`, full width; buttons full width.

### Info sheet and Redeal sheet
- `.info-overlay`: fixed inset 0 `z-index: 50`, flex align-end center, background `rgb(6 4 16 / 0.62)`.
- `.info-sheet`: relative, width 100%, max-width `480px`, max-height `70vh`, overflow-y auto, padding `1.2rem 1.1rem calc(0.9rem + max(0.9rem, var(--sab)))`, radius `var(--radius) var(--radius) 0 0`, background `var(--panel)`, `--text`, border `1px solid var(--violet)` with no bottom, sheet shadow, `info-slide-up 0.25s ease-out`.
- `.info-sheet h3` margin `0.6rem 0 0.4rem`, `--neon-soft`; `p` margin `0 0 0.6rem`, line-height `1.45`.
- `.info-close` (used with `.icon-btn`): absolute `top: 0.4rem; right: 0.4rem`, `2.75rem` circle, border `1px solid var(--line-soft)`, background `rgb(0 0 0 / 0.35)`, `--text`; hover border `--lilac`; focus-visible lilac 2px offset 2px.
- `.info-img` full width, height `11rem`, contain, radius `var(--radius-btn)`, background `rgb(0 0 0 / 0.3)`; `.info-src` `0.8rem` `--lilac`; `.info-note` italic `--text` with left `3px solid var(--violet)` and padding-left `0.7rem`.
- Redeal pieces: `.redeal-open { align-self: center }`; `.redeal-sheet` flex column gap `0.4rem`; `.redeal-btn` full width centered; `.redeal-help` `0.85rem` centered margin `0 0 0.6rem`; `.redeal-sub` `0.9rem` weight 600 `--lilac` centered margin `0.8rem 0 0.3rem`; `.redeal-chips` centered; `.redeal-ai` flex column gap `0.5rem` margin-top `0.4rem`, `[hidden]` display none; `.redeal-error` gold notice (see status lines). `.eye-btn` `2.75rem` circle, border `1.5px solid var(--line)`, background `rgb(0 0 0 / 0.35)`, `--lilac`; hover lilac + `--glow-v`.

### Register sheet and PriceStepper (Subasta)
- `.register-overlay`: fixed inset 0 `z-index: 100`, flex align-end center, background `rgb(6 4 16 / 0.65)`, `overlay-in 0.2s ease`.
- `.register-sheet`: width 100%, max-width `480px`, background `var(--panel)`, border `1px solid var(--violet)` (no bottom), radius `var(--radius) var(--radius) 0 0`, padding `1.5rem 1.25rem calc(1.1rem + max(1rem, var(--sab)))`, sheet shadow, `sheet-up 0.25s cubic-bezier(0.2, 0.9, 0.3, 1)`.
- ≥640px: overlay centers; sheet max-width `540px`, radius `var(--radius)`, bottom border `1px solid var(--violet)`, padding `2rem 2.5rem`, `sheet-scale`; title `1.3rem`; player chips gap `0.75rem`, margin-bottom `2rem`, padding `0.8rem 1.4rem`, `1.05rem`; sections margin-bottom `2rem`; label `1rem`; stepper gap `0.75rem`; step-btn `3.5rem`, `1.1rem`; step-value min-width `5rem`, `2.4rem`; actions gap `1rem`.
- `.register-title` centered uppercase 800 `--neon-soft`; `.player-chips` flex wrap center gap `0.5rem` margin-bottom `1.5rem`; `.register-section` margin-bottom `1.5rem`; `.register-label` `0.95rem` weight 600 centered; `.register-actions` flex gap `0.75rem`; `.register-cancel` flex 1, `.register-confirm` flex 2.
- `.price-stepper`: flex center gap `0.5rem`. `.step-btn`: min-width `3rem`, height `3rem`, padding `0 0.8rem`, radius `var(--radius-btn)`, border `1.5px solid var(--line)`, same gradient/button shadow as `.btn`, `1rem` weight 800; hover lilac + `--glow-v`; active scale `0.95`; `.minus` color `--magenta`; disabled `.35` opacity. `.step-value`: min-width `4rem`, `2rem` weight 800 tabular-nums `--gold` centered, text-shadow `0 0 14px rgb(247 201 72 / 0.4)`.

### Subasta game screen
- `.subasta-screen { padding-top: calc(4.8rem + var(--sat)) }`; `.subasta-main` flex column gap `1rem`, padding `1rem 1.25rem 2rem`, max-width `640px`, margin auto, width 100%; auto vertical margins center group while it fits.
- Order chips `.order-chip`: pill, `rgb(0 0 0 / 0.35)` bg, border `1px solid var(--line-soft)`, padding `0.4rem 0.8rem`, `0.85rem`, `--text-dim`; `.starter` gold border/text + `0 0 14px rgb(247 201 72 / 0.35)`. Renders `▶ ` prefix for starter and avatar badge.
- `.item-card`, `.game-over-card`: centered, padding `2rem 1.5rem`, background `var(--panel)`, border `1px solid var(--violet)`, radius `var(--radius)`, shadow `--halo`. `.item-name` uppercase 900 `2.2rem` `--neon-soft`; `.item-note` dim `0.95rem`; `.item-hint` `0.85rem` dim margin-top `1rem`, `strong` gold. `.register-btn` full-width centered. `.consensus-card` centered; `.consensus-proposal` `1.1rem` margin `.2rem 0 .6rem`, `strong` gold.
- `.table-card`: background `var(--panel)`, border `1px solid var(--line)`, radius `var(--radius-btn)`, padding `1rem`, overflow-x auto, shadow `--halo`. `.subasta-table` width 100%, collapse, `0.85rem`; cells padding `0.6rem 0.5rem`, left, border-bottom `1px solid rgb(168 85 247 / 0.18)`; th `--lilac` `0.72rem` weight 600 uppercase `0.08em`.
- `.slots` flex gap `3px`; `.slot` `12px` square radius `4px`, background `--surface-3`, border `1px solid var(--line-soft)`; `.slot.full` background `--violet`, border `--lilac`, glow `0 0 8px var(--violet)`. `.items-list` flex wrap gap `3px`; `.mini` `0.68rem` padding `2px 6px` pill background `rgb(168 85 247 / 0.2)`; `.empty-cell` dim.
- `.money-out` `--magenta`, tabular-nums; `.money-left` `--win`, tabular-nums.
- Registration panel `.reg-table`: width 100%, collapse, margin `.4rem 0 .2rem`, `0.95rem`; th `--lilac` `0.72rem` 600 uppercase `0.08em`, padding `.35rem .4rem`, border-bottom `--line-soft`; td padding `.5rem .4rem`, border-bottom `rgb(168 85 247 / 0.18)`; `.reg-price` gold tabular-nums; `tr.reg-off td` `--magenta`; `tr.reg-pending td` opacity `.55` italic; `.reg-alert` gold `0.92rem`.

### Subasta end «Las mesas» table
- `.subasta-end-main`: flex column gap `1rem`, width 100%, max-width `520px`, margin `0 auto`.
- `.headline`: grid centered gap `0.45rem`, padding-top `0.4rem`, centered text. `.headline-kicker.kicker-accent`: pill, padding `.3rem .85rem`, radius `999px`, `0.82rem` weight 700, background `rgb(168 85 247 / 0.16)`, `--lilac`, border `1px solid var(--line)`; text «Y el ganador es…». `.headline-title`: `1.65rem`, 800, `line-height: 1.1`, `letter-spacing: 0.01em`, no transform, `text-wrap: balance`, `--neon-soft`; text «¡Que empiece el debate!».
- `.key-card`: radius `var(--radius)`, border `1px solid var(--line-soft)`, padding `.75rem .8rem`, background `var(--panel)`, shadow `--halo`; `h2` `0.7rem` 700 uppercase `0.14em` dim, left aligned, margin `0 0 .5rem`, no text-shadow. `.legend` grid 2 columns gap `.32rem .55rem`, no bullets; li flex center gap `.42rem`, `0.75rem`, line-height 1.2; last item spans both columns. `.letter` `1.2rem` square radius `6px`, `0.68rem` weight 800, background `rgb(255 255 255 / 0.06)`, border `1px solid var(--line-soft)`.
- Criteria colors: `.c-a` `--lilac` (Aura), `.c-t` `--violet-lit` (Trayectoria e Historia), `.c-u` `--accent-2` (Utilidad Real / Práctica), `.c-q` `--magenta` (Química / Escenas y Comedia), `.c-l` `--gold` (Legado / Impacto). Each `<abbr>` uses the same class as its letter header; table cells are plain numbers with one decimal.
- `.mesas`: grid gap `.85rem`. `.mesa`: radius `var(--radius)`, overflow hidden, border `1px solid var(--line-soft)`, background `var(--panel)`, shadow `--halo`; `::before` is a `2px` top bar `linear-gradient(90deg, var(--lilac), var(--violet) 55%, var(--magenta))` opacity `.85`.
- `.mesa-head`: flex center gap `.6rem`, padding `.7rem .8rem .55rem`, border-bottom `1px solid var(--line-soft)`. Avatar `2.4rem` (`1.3rem` icon) or dot `1rem` no margin. `h2` (`.mesa-name`) `1.1rem` 800 `line-height: 1.2`, no tracking/transform, no text-shadow, `overflow-wrap: anywhere`. `.mesa-count` margin-left auto, flex none, `0.72rem`, `--text-dim`.
- `.chars` table: width 100%, collapse, `table-layout: fixed`. Header th padding `.45rem .3rem .3rem`, `0.66rem` 800 `letter-spacing: 0.04em`, centered, background `rgb(0 0 0 / 0.18)`, border-bottom `--line-soft`; first th left, padding-left `.8rem`, `0.6rem`, uppercase `0.12em`, dim. Criteria columns fixed `2.4rem` (`@media (max-width: 360px)` `2.1rem`, header `0.62rem`, td padding-inline `0.2rem`, `0.76rem`, mesa-head padding-inline `.65rem`). `abbr` no underline, help cursor. Cells padding `.45rem .3rem`, `0.8rem` weight 600 tabular-nums, centered, border-bottom `1px solid rgb(244 242 255 / 0.06)`; last row no border. `.cname` left, padding-left `.8rem`, `0.84rem` 700, line-height 1.2, `overflow-wrap: anywhere`. Missing notes are «—», never errors.
- `.end-actions`: grid gap `.55rem`, width 100%, max-width `520px`, margin auto; buttons full width min-height `3.15rem`. «Volver a la sala» is primary; the topbar carries the discreet «Salir de la sala».
- Motion: under `prefers-reduced-motion: no-preference`, children of `.subasta-end-main` and `.mesas > .mesa` run `end-rise 0.38s ease both` with the stagger listed in Motion.

### Generating overlay (AI catalog)
- `.gen-overlay`: fixed inset 0, `z-index: 200`, grid centered, background `radial-gradient(ellipse 60% 40% at 50% 50%, rgb(168 85 247 / 0.28), transparent 70%), rgb(13 11 30 / 0.86)`, `backdrop-filter: blur(10px)`.
- `.gen-stage`: relative grid centered gap `0.9rem`. `.gen-ball`: `56px` circle, radial gold `circle at 35% 30%, #ffe9a3, var(--gold) 60%, #a97b0d`, shadow `0 10px 30px rgb(247 201 72 / 0.35)`, `gen-drop 2.8s cubic-bezier(0.3, 0.7, 0.4, 1) infinite`. `.gen-icon`: absolute top `-4px`, `64px`, gold, opacity 0, `gen-pop 2.8s infinite`, `drop-shadow(0 0 12px rgb(247 201 72 / 0.6))`; svg 100%. `.gen-ground`: `120px × 4px` pill, `--violet`, `--glow-v`. `.gen-text`: `1rem` weight 700 `letter-spacing: 0.04em`, `--neon-soft`.

### Screen diagnostics `.vp-diag`
- Internal only, never part of the UI: fixed top strip (`inset: 0.5rem 0.5rem auto 0.5rem`), `z-index: 9999`, max-height `80vh`, overflow auto, mono `11px`, line-height 1.4, `#0d0b1e` on `#f4f2ff`, `2px solid var(--violet)` border, radius `8px`, padding `.55rem .65rem`, shadow `0 0 0 2px #0d0b1e, 0 12px 40px rgb(0 0 0 / 0.6)`, pointer cursor; long-press on the music button opens it.

## Accessibility

- Contrast targets: WCAG AA for text on all surfaces; `--violet-lit` exists specifically for small text (`T` column) because `--violet` is only 4.1:1 on panel surfaces.
- Focus visible: `outline: 2px solid var(--lilac); outline-offset: 2px` across buttons, fields, chips, cards, steps, music, install controls; ticket buttons (`.rooms-ticket`, `.lote`) use offset `3px`; hub linked game card and focus-within name ticket also call attention through `--accent-2` / `--lilac` borders; fields also change border to `--lilac` and add `--glow-v`.
- Error/notice text never uses red: gold (`--gold`) or lilac (`--lilac`) only.
- Semantic landmarks and labels; custom controls expose state via `aria-pressed`, `aria-checked`, `aria-selected`, `aria-expanded`, `role="status"` / `role="alert"`; icon-only controls (music, close, step buttons) have `aria-label`.
- Reduced motion: game disables animation/transitions and hides the falling ball, showing the static gavel; cartelera screens opt into motion only under `prefers-reduced-motion: no-preference` and turn it off wholesale under `reduce`; hub `motion-safe:` utilities drop entrance/hover motion while cards keep their tilt; hover lift and stage/neon animations are opt-in under `prefers-reduced-motion: no-preference`.
- Touch targets: primary controls ≥ `2.75rem`–`3.25rem`; icon buttons `2.75rem`; install button/close `2.75rem`; small chips min-height `2.8rem`; cartelera giant CTAs `3.9rem`–`4.3rem`; difficulty options `2.75rem`; ticket rows are one full-width button; disabled/locked tickets use `aria-disabled` plus a visible lock icon and reason text, never color alone.
- Long content: `overflow-wrap: anywhere` on item name, mesa name, character name; stage scrolls while dock stays fixed; table cells use fixed criteria columns on narrow screens.

## History

Changes vs. the previous capture (values that were stale, added, or corrected):

- **Per-game home wallpaper, rooms heading removal and hub order (v2.17.0)**: the per-game rooms home (`/impostor/`, `/subasta/`, `/basta/`) drops the «Salas de …» `h1.rooms-heading` (its `.rooms-head__row` is no longer rendered), keeping the «Noche de juegos» kicker and «Toca una sala para entrar.» subtitle with the game name in the topbar; the global `/salas/` hub keeps its «¿A qué jugamos?» heading. Basta and Subasta homes paint a game-tinted ghost wallpaper behind the stage (`.rooms-wallpaper`, pure inline SVG, `aria-hidden`, `pointer-events: none`): Basta a cyan ruled notebook with category names and A/Ñ/B letters, Subasta a gold perforated lot-ticket roll with LOTE 07/12/21 stubs and `$` seals; `rooms.css` adds `.screen.rooms-screen[data-game="basta"|"subasta"]` tints (cyan/gold radials). Impostor keeps its Mansión Clue background and the global hub mounts no wallpaper. The hub playable cards are reordered Basta → Impostor → Subasta. Version bumped to `v2.17.0`.
- **No light cone for Basta and Subasta (v2.16.2)**: every Basta and Subasta screen root now carries `data-game="basta"` / `"subasta"` (the Basta mode/play/result screens, Subasta config and end, and the shared join screen add it in markup; the shared home/lobby already carry the page's game). `game-shell.css` drops the generic top-center cone and the entry beam for those two games (`.screen[data-game="basta"]::before, .screen[data-game="subasta"]::before` and the `.home-beam` equivalents `{ display: none }`), so only Impostor keeps the stage light; the earlier lobby-only override in `rooms.css` was removed in favor of the single shared hook. Version bumped to `v2.16.2`.
- **Lobby sticker identities (v2.16.1)**: Basta and Subasta got their own lobby identity art — Basta a cyan notebook + letter die (A/Ñ/B), Subasta a gold numbered paddle + sealed lot — with a one-line rule tag («La letra se sortea al empezar la ronda.» / «Todos tienen $20 y 4 espacios.»). `rooms.css` adds `.screen.lobby-screen[data-game="basta"]` (cyan `--gc-deep`/`--gc-btn-border` `#1283b3`, cyan pulse/`--btn-shadow`) and the vertical `.game-banner__art`/`__tag`; Impostor keeps its medallion. Basta's own stage scrollbars are visually hidden (`scrollbar-width: none`) without disabling touch/wheel/keyboard scroll. Version bumped to `v2.16.1`.
- **One-tap start with default config (v2.12.1)**: opening the Impostor host lobby with no valid theme auto-saves a default config into `rooms.config` once (the host's last used theme persisted in `localStorage` when a round starts or config is saved, else the first shared quick-theme chip, easy difficulty, one impostor) so `configReady` is true by default while staying the start gate. The lobby dock's secondary action now reads «Configurar · <tema>» (muted tiny theme, truncated, 44px target, 360-safe). The config screen's primary action is now «Iniciar partida» (same start-round flow and player minimum, `aria-disabled` with the same hint when short) and «Volver» saves valid edits and returns to the lobby; «Guardar y volver» is gone. Version bumped to `v2.12.1`.
- **Lobby direct start + live room list (v2.12.0)**: Impostor host dock shows «Iniciar partida» and «Configurar» together; Iniciar is `aria-disabled` until at least 3 players and a saved valid theme/config exist, tapping it explains the blocker («Primero elige el tema» / missing players / too many impostors) and highlights Configurar. Config's primary action is now «Guardar y volver» and never deals a round; the lobby starts via the existing start-round edge function. The open-rooms list subscribes to `rooms` and `players` postgres_changes (300 ms debounce, 30 s fallback poll, refresh on visibility/focus/reconnect). Version bumped to `v2.12.0`.
- **Card silhouette parity (v2.11.2)**: crew and impostor reveal the same card structure (label «Tu palabra», `.word`, `.eye-btn`, stub) with identical height; the impostor helper moved outside the card into `.card-helper` (crew «Describe sin decirla», impostor «Inventa y que no te descubran», reserved height, empty face-down) and companions sit in `.card-companions` outside the card; no role-specific class, mask glyph or accent. Version bumped to `v2.11.2`.
- **Owner polish (v2.11.1)**: removed the «N en vivo» live count badge and shortened the cartelera label to «Toca para entrar»; room ticket mini-avatars now show the chosen player icon (blank colored circle when none) instead of initials; lobby placeholder slots are gone and the count pill shows `N / 10 en sala`; the card-loading deal moment is a centered envelope ticket with seal and «Repartiendo cartas…»; Impostor guest copy drops «host» (Subasta keeps its wording). Version bumped to `v2.11.1`.
- **Mansión Clue (v2.11.0)**: added the Impostor-scoped `src/games/impostor/mansion-clue.css` theme (hook `data-game="impostor"`), the gold `.orn` divider, lobby `.medallion` + `.suspect-pip` cards, bottom-stub envelopes with the face-down wax seal, amber mansion background, and the Impostor host-role de-duplication (shared lobby/home stay unchanged for Subasta/Basta). Version bumped to `v2.11.0`.
- **2026 sync**: sources corrected and expanded — `src/style.css` was renamed to `src/shared/styles/game-shell.css`; `src/shared/styles/rooms.css`, `src/games/impostor/config.css`, `src/games/subasta/subasta-config.css`, `src/games/subasta/subasta-game.css` and `src/games/basta/basta.css` are now documented. Hub palette/radius/shadow/font/background tokens moved from the old hub `:root` to the Tailwind 4 `@theme` block in `src/styles/tailwind.css` (`--color-*`, `--radius-hub` 18px, `--radius-ticket` 16px, `--radius-sticker`, `--radius-btn`, `--font-sans`, `--shadow-hub`, `--shadow-card`, `--shadow-glow-v`, `--text-shadow-neon-soft`, `--background-image-hub`, `--animate-fade-in-up`); `src/styles/global.css` now holds only `--sab`, `.music-btn`, `.install-sheet*`, `.app-version`, `.vp-diag`. Hub header/hero/game cards are Tailwind utilities in `src/layouts/Layout.astro` / `src/pages/index.astro` (cards are now tilted ticket cards with 7px game bands, `1.4rem` 900 titles, 8px/6px CTA/badge radii, 0.62 soon opacity, 3px hover top lift); stale hub values (`--radius` 12px card, `4px` CTA, 2-column grid, translateY hover) corrected. Added `## Cartelera de boletos` with the `--gc*`, `--stub*`, `--lv`, `--rot`, `--pulse-*`, `--btn-shadow`, `--av`, `--x`, `--r` scoped properties and per-screen rules, plus cartelera motion rows. App version now `v2.11.0` and runtime paths point at `src/shared/*`.

- Neon palette added: `--violet`, `--lilac`, `--magenta`, `--violet-lit`, `--line`, `--line-soft`, plus glow/shadow tokens `--halo`, `--glow-v`, `--glow-r`, `--neon`, `--neon-soft`, `--panel`, `--radius-sticker`, `--radius-btn`, and safe-area/topbar tokens `--sat`, `--sab`, `--edge-nav`, `--topbar-h`.
- Body background: the game `src/shared/styles/game-shell.css` paints violet/magenta layers; the hub paints pink/cyan via `--background-image-hub` (`bg-hub`, `Layout.astro`). Both are recorded.
- Buttons: border now `1.5px solid var(--line)`, radius `var(--radius-btn)` (10px), hover `--lilac` + `--glow-v`, primary uses `--glow-r` + inset and stronger red hover glow; `.btn.ghost.back` uses lilac text and violet text-shadow. Previous border/radius/hover values were stale.
- Topbar: previous capture said solid `var(--bg)` with `--surface-2` border; current `.topbar` is `rgb(13 11 30 / 0.88)` with `blur(8px)`, `--line-soft` border, and violet shadow. Hub header keeps `rgb(13 11 30 / 0.72)` + `blur(12px)`.
- Hub: hero title is now `clamp(2.2rem, 10vw, 3.4rem)` with `linear-gradient(90deg, var(--text), var(--accent))`; `.hub` padding is `2rem 1.25rem 4rem`; game card is `12px` radius, `linear-gradient(160deg, ...)`, `1.5px solid var(--surface-3)`, rotated sticker transforms, `gap .85rem`, `padding 1.1rem 1.2rem`, CTA `4px` radius with `--accent-2` and `#0d0b1e` text; new `.game-card--soon` opacity `.55` and `.game-card__badge` dashed.
- Install invitation and iOS sheet added: `.install-btn` / `.install-btn__icon` (Lucide download) moved into the hub topbar `.hub-actions` beside the speaker, label «Instalar» with `aria-label="Instalar app"`, 44px pill collapsing to icon-only ≤360px; `.install-sheet` / `.install-sheet__card` / `__icon` (Lucide share) / `__text` (exact IOS hint) / `__close` («Cerrar»), plus `.music-btn` and `.app-version`.
- Version badge recorded: `.app-version` mono `0.625rem` (`0.5rem` ≤700h), fixed bottom center, `--text-dim`.
- Avatars recorded: `.player-avatar` gradient violet circle, `.player-avatar .avatar-ic`, `.avatar-grid`/`.avatar-opt` gallery and states, `.player-dot` fallback palette, `.mesa-head` avatar sizing.
- Word card: background now `var(--panel)`, border `1.5px solid var(--violet)`, shadow `--halo` + inset, face-down violet diagonal stripes, revealed white diagonal stripes; `.word` `1.9rem` 900, `.card-sub` `rgb(255 255 255 / 0.75)`.
- Countdown: now `clamp(7rem, 42vw, 13rem)`, weight 900, `--text` with `--neon` text-shadow (was red/accent glow).
- Verdict: `.verdict` defaults to `--lilac`, win `--win`, lose `--magenta`; money-out is now `--magenta` (not accent), money-left `--win`.
- Register sheet / info sheet / dock / tables now use `--panel`, violet borders, `--halo` or dock/sheet shadows; `.step-btn` radius is `--radius-btn`; `.step-value` `2rem`/`2.4rem` gold.
- Subasta «Las mesas» end table recorded in full: headline, criteria key card (`.c-a`/`.c-t`/`.c-u`/`.c-q`/`.c-l`), per-player `.mesa` card with lilac→violet→magenta top bar, fixed criteria columns, `.chars` typography, `.end-actions`, `end-rise` stagger and ≤360px compaction.
- Motion table updated with stage/end/home/neon-fail animations, reduced-motion opt-in behavior, and current transition list.
- Status/notice rule recorded explicitly: gold (`--gold`) or lilac (`--lilac`), never red.

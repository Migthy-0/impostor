# Migthy Games — Design System

Synced from the current CSS and markup. Only values present in the sources are recorded; nothing is invented.

Sources (READ-ONLY):
- `src/shared/styles/game-shell.css` — Impostor/Subasta game SPA tokens, components, entry screen, motion (formerly `src/style.css`).
- `src/games/basta/basta.css` — Basta answer-sheet styles layered on the game-shell tokens.
- `src/styles/tailwind.css` — hub Tailwind 4 entry and `@theme` tokens (imported only by `src/layouts/Layout.astro`).
- `src/styles/global.css` — Migthy Games hub shell components that Tailwind utilities do not express: install invitation/sheet, version badge, music button.
- Markup and runtime behavior: `src/pages/index.astro`, `src/pages/impostor.astro`, `src/pages/subasta.astro`, `src/pages/basta.astro`, `src/layouts/Layout.astro`, `src/layouts/GameLayout.astro`, `src/shared/screens/*.js`, `src/games/*/screens/*.js`, `src/shared/components/*.js`, `src/games/subasta/components/*.js`, `src/shared/install-prompt.js`, `src/shared/icons.js`, `src/shared/avatars.js`, `src/shared/avatar.js`, `src/shared/app-version.js`, `src/shared/ui.js`, `src/shared/lifecycle.js`.

Scope notes:
- No `[data-theme]` or `@theme` blocks exist — only `:root` blocks.
- The game `:root` and hub `:root` disagree on two shared tokens: `--radius` (`16px` game / `18px` hub) and `--shadow` (game / hub). Both are recorded separately below.
- The hub `:root` omits `--win`, `--magenta`, `--violet-lit`, `--line`, and `--line-soft`; hub CSS uses literals where it needs those colors.
- `src/style.css` declares a second `:root` near the entry-screen block that repeats `--violet`, `--lilac`, `--magenta`, `--glow-v`, and `--glow-r` with the same values as the first block.

## Colors

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--bg` | `#0d0b1e` | App + hub background; primary button text on `--accent` | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--surface` | `#16122e` | Cards, buttons, rows, sheets, panel gradient base | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--surface-2` | `#1f1a45` | Raised surfaces, panel gradient top, menus, sheets | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--surface-3` | `#2a2358` | Slot base, hub card border | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--accent` | `#ff4d6d` | Primary red action, brand mark, primary button gradient, logo gradient stop | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--accent-deep` | `#c9184a` | Primary button border / deep gradient stop | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--accent-2` | `#4dc9ff` | Cyan secondary accent: hub `Jugar` CTA, criteria U, levels/hub geometry | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--gold` | `#f7c948` | Prices, warnings, selected bidder, host crown, criteria L | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--win` | `#4ade80` | Success: copied flag, win verdict, money left | `src/style.css` `:root` (game only) |
| `--text` | `#f4f2ff` | Primary text | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--text-dim` | `#9b94c0` | Hints, labels, dim icons, version badge | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--violet` | `#a855f7` | Violet neon: borders, dock edge, active outlines, spotlight, avatar ring | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--lilac` | `#d8b4fe` | Light violet text/accent: focus, labels, icons, selected chips, code | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--magenta` | `#e879f9` | Danger/alert pink: lose verdict, money-out, lever danger, criteria Q | `src/style.css` `:root` (game only) |
| `--violet-lit` | `#c084fc` | AA-safe violet for small text on surfaces (criteria T column) | `src/style.css` `:root` (game only) |
| `--line` | `rgb(168 85 247 / 0.5)` | Violet borders, dividers, field/switch rings | `src/style.css` `:root` (game only) |
| `--line-soft` | `rgb(168 85 247 / 0.28)` | Soft violet borders, table row separators, inactive chip borders | `src/style.css` `:root` (game only) |

Hub literals (hub `:root` has no `--line` / `--win` / `--magenta` / `--violet-lit`):
- `rgb(168 85 247 / 0.4)` — hub `.music-btn` border; `rgb(168 85 247 / 0.5)` — `.install-btn` / `.install-sheet__close` border; `rgb(168 85 247 / 0.1)` — `.install-btn` background; `rgb(168 85 247 / 0.16)` — `.install-sheet__icon` background; `rgb(168 85 247 / 0.18)` — hub music-on background.
- `rgb(13 11 30 / 0.72)` — `.hub-header` / `.install-sheet` backdrop; `rgb(244 242 255 / 0.08)` — hub header bottom border; `rgb(244 242 255 / 0.06)` — `.game-card--soon` icon background; `rgb(244 242 255 / 0.14)` — dashed `.game-card__badge` border.
- `#0d0b1e` — `.game-card__cta` text on `--accent-2`; `#f7c948` / `rgb(247 201 72 / 0.12)` — `.game-card__icon--gold`; `rgb(255 77 109 / 0.12)` — game-card icon box.
- `rgb(0 0 0 / 0.5)` + `inset 0 1px 0 rgb(255 255 255 / 0.06)` — `.game-card` shadow; `rgb(0 0 0 / 0.35)` — `.music-btn` background.

Game literals worth knowing:
- Difficulty dots `.level-dot` default `var(--dot, #888)`; `.level-easy --dot: #4ade80`, `.level-medium --dot: #facc15`, `.level-hard --dot: #f87171`.
- Gold sphere `.gen-ball`: `radial-gradient(circle at 35% 30%, #ffe9a3, var(--gold) 60%, #a97b0d)`.
- Player fallback colors (`src/avatar.js`): `#ff5f7e`, `#5fd4ff`, `#ffcc66`, `#6ee7a0`, `#ff9f5a`, `#7aa2ff`, `#c49bff`, `#4fd1c5`.
- Alpha overlays recur as `rgb(255 255 255 / …)` (sheen) and `rgb(0 0 0 / …)` (depth/backdrop).

## Background depth

Always `background-attachment: fixed`. The game and hub currently paint different ambient layers.

Game (`src/style.css` `html, body`):
1. Violet radial top-center: `radial-gradient(1000px 520px at 50% -12%, rgb(168 85 247 / 0.2), transparent 62%)`
2. Magenta radial bottom-right: `radial-gradient(800px 400px at 85% 112%, rgb(232 121 249 / 0.08), transparent 55%)`
3. Bottom-up vignette: `linear-gradient(transparent, rgb(0 0 0 / 0.4))`

Hub (`src/styles/global.css` `html, body`):
1. Pink radial top-center: `radial-gradient(1100px 480px at 50% -12%, rgb(255 77 109 / 0.16), transparent 60%)`
2. Cyan radial bottom-right: `radial-gradient(800px 420px at 88% 108%, rgb(77 201 255 / 0.1), transparent 55%)`
3. Bottom-up vignette: `linear-gradient(transparent, rgb(0 0 0 / 0.35))`

Game screens also paint a violet spotlight:
- `.screen:not(.home)::before` sits behind content at the top center: width `min(100%, 560px)`, height `55%`, gradient `linear-gradient(180deg, rgb(216 180 254 / 0.16), rgb(168 85 247 / 0.03) 80%, transparent)`, `clip-path: polygon(42% 0, 58% 0, 100% 100%, 0 100%)`.
- `.screen.home` uses `.home-beam` with a wider beam: `min(130%, 640px)`, height `70%`, `linear-gradient(180deg, rgb(216 180 254 / 0.3), rgb(168 85 247 / 0.05) 80%, transparent)`, `clip-path: polygon(44% 0, 56% 0, 100% 100%, 0 100%)`.

## Typography

Font stacks:
- Body/UI: `system-ui, -apple-system, sans-serif` (`src/style.css`, `src/styles/global.css` `html, body`).
- Mono: `ui-monospace, monospace` (`.room-code`, `.mono`, `.topbar-code`).
- Version badge: `ui-monospace, SFMono-Regular, Menlo, monospace` (`.app-version`).
- Diagnostics: `ui-monospace, SFMono-Regular, monospace` (`.vp-diag`).

| Element | Size | Weight | Notes | Source |
| --- | --- | --- | --- | --- |
| Game logo `.logo` | `clamp(2.5rem, 12vw, 4rem)` | 900 | uppercase; margin 0 | `src/style.css` `.logo` |
| Home logo `.home .logo` | short viewports: `clamp(2rem, 8dvh, 3rem)` (≤700h), `clamp(1.7rem, 9dvh, 2.4rem)` (≤560h) | 800 | `letter-spacing: 0.22em`, `padding-left: 0.22em`, `color: var(--text)`, `text-shadow: 0 0 12px rgb(216 180 254 / 0.7), 0 0 32px rgb(168 85 247 / 0.8), 0 0 64px rgb(232 121 249 / 0.5)` | `src/style.css` `.home .logo` |
| Hub kicker `.kicker` | `0.68rem` | 800 | uppercase, `letter-spacing: 0.14em`, accent border/color, `rotate(-2deg)` | `src/styles/global.css` `.kicker` |
| Hub hero `.hero__title` | `clamp(2.2rem, 10vw, 3.4rem)` | 900 | `line-height: 0.98`, `letter-spacing: -0.02em`, `background: linear-gradient(90deg, var(--text), var(--accent))` clip text | `src/styles/global.css` `.hero__title` |
| Hub subtitle `.hero__sub` | `1rem` | — | `line-height: 1.4`, `--text-dim`, `rotate(-0.6deg)`, max-width `34rem` | `src/styles/global.css` `.hero__sub` |
| Hub section title `.games__title` | `0.72rem` | 800 | uppercase, `letter-spacing: 0.16em`, `--text-dim` | `src/styles/global.css` `.games__title` |
| Game card name `.game-card__name` | `1.05rem` | 900 | uppercase, `letter-spacing: 0.02em` | `src/styles/global.css` `.game-card__name` |
| Game card desc `.game-card__desc` | `0.83rem` | — | `line-height: 1.3`, `--text-dim` | `src/styles/global.css` `.game-card__desc` |
| Game card CTA `.game-card__cta` | `0.78rem` | 800 | uppercase, `letter-spacing: 0.06em` | `src/styles/global.css` `.game-card__cta` |
| Game card badge `.game-card__badge` | `0.72rem` | 800 | uppercase, `letter-spacing: 0.06em`, `--text-dim` | `src/styles/global.css` `.game-card__badge` |
| Install button `.install-btn` | `0.82rem` | 700 | `letter-spacing: 0.04em`, `--lilac` | `src/styles/global.css` `.install-btn` |
| Install sheet text `.install-sheet__text` | `1rem` | — | `line-height: 1.4` | `src/styles/global.css` `.install-sheet__text` |
| Install sheet close `.install-sheet__close` | `0.85rem` | 700 | `--lilac` | `src/styles/global.css` `.install-sheet__close` |
| Screen heading `.screen h2` | `1.5rem` | 800 | uppercase, `letter-spacing: 0.12em`, `--text`, `text-shadow: var(--neon-soft)` | `src/style.css` `.screen h2` |
| Register title `.register-title` | `1.15rem` → `1.3rem` desktop (≥640px) | 800 | uppercase, `letter-spacing: 0.12em`, `--neon-soft`; margin `0 0 1rem` (`1.25rem` desktop) | `src/style.css` `.register-title` |
| Item name `.item-name` | `2.2rem` | 900 | uppercase, `letter-spacing: 0.04em`, `--neon-soft`, `overflow-wrap: anywhere` | `src/style.css` `.item-name` |
| End headline `.headline-title` | `1.65rem` | 800 | `line-height: 1.1`, `letter-spacing: 0.01em`, no transform, `text-wrap: balance`, `--neon-soft` | `src/style.css` `.headline-title` |
| End kicker `.headline-kicker` | `0.82rem` | 700 | pill, `letter-spacing: 0` | `src/style.css` `.headline-kicker` |
| Body | `1rem` | 400 | — | both `html, body` |
| Button label `.btn` | `1.05rem` | 700 | — | `src/style.css` `.btn` |
| Back button `.btn.ghost.back` | `0.95rem` | 700 | padding `0.55rem 0.85rem`, min-height `2.8rem`, `--lilac` | `src/style.css` `.btn.ghost.back` |
| Field `.field` | `1.1rem` | inherit | centered; min-height `3.1rem` | `src/style.css` `.field` |
| Code field `.field.code` | `2rem` | inherit | `letter-spacing: 0.3em` (inherits body font; not mono) | `src/style.css` `.field.code` |
| Room code `.room-code` | `clamp(1.8rem, 12vw, 3rem)` | 700 | mono, `letter-spacing: 0.3em`, `--lilac`, `--neon-soft` | `src/style.css` `.room-code` |
| Room code in chip `.code-chip .room-code` | `clamp(1.5rem, 9vw, 2.2rem)` | 700 | mono | `src/style.css` `.code-chip .room-code` |
| Topbar title `.topbar .topbar-title` | `0.9rem` | 800 | uppercase, `letter-spacing: 0.12em`, ellipsis | `src/style.css` `.topbar-title` |
| Topbar code `.topbar .topbar-code` | `0.85rem` | — | mono, `letter-spacing: 0.2em`, `--lilac` | `src/style.css` `.topbar-code` |
| Countdown `.countdown` | `clamp(7rem, 42vw, 13rem)` | 900 | `--text`, tabular-nums, `line-height: 1`, `text-shadow: var(--neon)` | `src/style.css` `.countdown` |
| Countdown label `.countdown-label` | `0.9rem` | — | uppercase, `letter-spacing: 0.14em`, `--lilac` | `src/style.css` `.countdown-label` |
| Hint base `.hint` | inherited | — | `--text-dim`, margin 0; specific usages set `.85rem` / `.88rem` / `.95rem` / `.78rem` / `.9rem` | `src/style.css` `.hint` and variants |
| Status / notice line `.status-line`, `.redeal-error` | `0.88rem` | — | `--gold`, centered with `0.35rem` gap | `src/style.css` `.status-line, .redeal-error` |
| Footnote `.footnote` | `0.85rem` | — | `--text-dim`, inline-flex, gap `0.4rem` | `src/style.css` `.footnote` |
| Category chip `.cat-chip`, `.player-chip` | `0.94rem` | 600 | pill, min-height `2.8rem` | `src/style.css` `.cat-chip, .player-chip` |
| Room badge `.player-count-badge`, `.waiting-chip` | `0.95rem` | — | pill, `--lilac`, gap `0.5rem` | `src/style.css` `.player-count-badge, .waiting-chip` |
| Step value `.step-value` | `2rem` → `2.4rem` desktop | 800 | `--gold`, tabular-nums, text-shadow `0 0 14px rgb(247 201 72 / 0.4)` | `src/style.css` `.step-value` |
| Word card `.card .word` | `1.9rem` | 900 | `--neon-soft`, padding `1rem` | `src/style.css` `.card .word` |
| Impostor label `.card .impostor-label` | `1.7rem` | 900 | uppercase, `letter-spacing: 0.12em`, `--neon-soft` | `src/style.css` `.card .impostor-label` |
| Word card sub `.card .card-sub` | `0.8rem` | — | `rgb(255 255 255 / 0.75)` | `src/style.css` `.card .card-sub` |
| Verdict heading `.verdict h3` | `1.5rem` | — | uppercase, `letter-spacing: 0.08em`, `--neon-soft` | `src/style.css` `.verdict h3` |
| Legend / criteria table `.chars` | `0.66rem` header, `0.8rem` cells, `0.84rem` name | 800/600/700 | see «Las mesas» rules | `src/style.css` `.chars` |
| Version badge `.app-version` | `0.625rem` (`0.5rem` ≤700h) | — | mono, `line-height: 1`, `letter-spacing: 0.04em`, `--text-dim` | `src/style.css` `.app-version`; `src/styles/global.css` `.app-version` |

## Spacing

| Context / token | Value | Source |
| --- | --- | --- |
| Screen padding (game) | `var(--topbar-h) 1.5rem calc(2rem + var(--sab))` | `src/style.css` `.screen` |
| Screen section gap | `1rem` | `src/style.css` `.screen` |
| Has-dock screen padding | `var(--topbar-h) 0 0` | `src/style.css` `.screen.has-dock` |
| Stage padding | `0.75rem 1.5rem 1rem`, max-width `520px` | `src/style.css` `.has-dock > .stage` |
| Dock padding | `1rem 1.25rem calc(0.75rem + max(0.75rem, var(--sab)))` | `src/style.css` `.dock` |
| Dock gap | `0.75rem` (`0.55rem` ≤700h) | `src/style.css` `.dock` |
| Hub padding | `2rem 1.25rem 4rem`, max-width `720px` | `src/styles/global.css` `.hub` |
| Hub header padding | `0.9rem 1.25rem` | `src/styles/global.css` `.hub-header` |
| Hub section gap | `games` margin-top `1.4rem`; grid gap `1.1rem` | `src/styles/global.css` `.games`, `.games__grid` |
| Hero padding | `1.2rem 0.2rem 1rem` | `src/styles/global.css` `.hero` |
| Install button spacing | `gap: 0.4rem`, `height: 2.75rem`, `padding: 0 0.9rem` (icon-only `2.75rem` ≤360px) | `src/styles/global.css` `.install-btn` |
| Install sheet padding | `1rem 1rem calc(var(--sab) + 1rem)`; card `1.35rem 1.25rem 1.2rem`, gap `0.85rem` | `src/styles/global.css` `.install-sheet`, `.install-sheet__card` |
| Button padding | `0.8rem 1.25rem`; min-height `3.1rem`; gap `0.55rem` | `src/style.css` `.btn` |
| Back button padding | `0.55rem 0.85rem`; min-height `2.8rem` | `src/style.css` `.btn.ghost.back` |
| Dock button | width `100%`, min-height `3.25rem` (`3rem` ≤700h, `2.9rem` ≤560h) | `src/style.css` `.dock > .btn` and media |
| Field padding | `0.95rem 1rem`; min-height `3.1rem` | `src/style.css` `.field` |
| Item card padding | `2rem 1.5rem` | `src/style.css` `.item-card` |
| Sheet padding (info / register) | `1.2rem 1.1rem` / `1.5rem 1.25rem` (`2rem 2.5rem` desktop) | `src/style.css` `.info-sheet`, `.register-sheet` |
| Config rail gap | `1.4rem` (`.config .stage`) | `src/style.css` `.config .stage` |
| Players / cat chips gap | `0.5rem` | `src/style.css` `.players`, `.cat-chips` |
| Action / vote stack gap | `0.8rem` | `src/style.css` `.actions, .vote-list` |
| Common micro-spacing values | `0.1rem`, `0.2rem`, `0.3rem`, `0.4rem`, `0.45rem`, `0.5rem`, `0.55rem`, `0.6rem`, `0.65rem`, `0.7rem`, `0.75rem`, `0.8rem`, `0.85rem`, `0.9rem`, `0.95rem`, `1rem`, `1.1rem`, `1.2rem`, `1.25rem`, `1.4rem`, `1.5rem`, `2rem`, `2.5rem`, `3rem`, `4rem` | both CSS sources |
| `--sat` | `env(safe-area-inset-top, 0px)` | Top status-bar inset used by topbar, screen padding and home dock | `src/style.css` `:root` |
| `--sab` | `env(safe-area-inset-bottom, 0px)` | Bottom gesture-bar inset used by docks, sheets, version badge | `src/style.css` `:root` |
| `--sab` (html.edge-nav) | `max(var(--edge-nav, 48px), env(safe-area-inset-bottom, 0px))` | Reserved bottom strip when the platform paints its navigation band and env reports 0 | `src/style.css` `html.edge-nav` |
| `--edge-nav` | `0px` | Default for the reserved bottom strip; set at runtime when needed | `src/style.css` `:root` |
| `--topbar-h` | `calc(3.3rem + var(--sat))` | Topbar height / screen top padding; `src/viewport.js` replaces it with the measured bar height | `src/style.css` `:root` |
| `--app-h` | `var(--app-h, 100dvh)` | Runtime fallback read by layout; measured visual viewport written by `src/viewport.js`; `100dvh` is the first-paint fallback | `src/style.css`, `src/styles/global.css` |

Component-scoped custom properties:

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--home-art` | `clamp(4rem, 30dvh, 17rem)` | Entry-screen art size that shrinks with short viewports | `src/style.css` `.screen.home` |
| `--dot` | `#888` | Fallback difficulty dot; `.level-easy` `#4ade80`, `.level-medium` `#facc15`, `.level-hard` `#f87171` | `src/style.css` `.level-dot`, `.level-easy/medium/hard` |

## Radius

| Token / context | Value | Usage | Source |
| --- | --- | --- | --- |
| `--radius` (game) | `16px` | info/register sheets, item card, dock top corners, mesa/key cards, end cards | `src/style.css` `:root` |
| `--radius` (hub) | `18px` | install sheet card | `src/styles/global.css` `:root` |
| `--radius-sticker` | `12px` | code chip, avatar options, home podium | `src/style.css` `:root` |
| `--radius-btn` | `10px` | buttons, fields, step buttons, player rows, tally/stats, info image, table card, register sheet controls | `src/style.css` `:root` |
| Card `.card` | `20px` | Impostor word card | `src/style.css` `.card` |
| Hub game card `.game-card` | `12px` | literal; not `--radius` | `src/styles/global.css` `.game-card` |
| Game card icon `.game-card__icon` | `10px` | icon box | `src/styles/global.css` `.game-card__icon` |
| Game card CTA / badge | `4px` | rectangular chips inside game cards | `src/styles/global.css` `.game-card__cta`, `.game-card__badge` |
| Custom select option / menu items | `8px` | `.cat-option`; menu container uses `--radius-btn` | `src/style.css` `.cat-option` |
| Letter / slot | `6px` / `4px` | criteria letter, table slot | `src/style.css` `.letter`, `.slot` |
| Pills / chips / toggles / install controls | `999px` | buttons/chips/tags/switch track/install button/sheet close/av-v1 pills | `src/style.css`, `src/styles/global.css` |

## Shadows & glow

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--shadow` (game) | `0 10px 34px rgb(0 0 0 / 0.5)` | `--halo` fallback and general depth | `src/style.css` `:root` |
| `--shadow` (hub) | `0 18px 40px rgb(0 0 0 / 0.45)` | `.install-sheet__card` alongside `--glow-v` | `src/styles/global.css` `:root` |
| `--halo` | `0 0 26px rgb(168 85 247 / 0.2), 0 12px 30px rgb(0 0 0 / 0.45)` | cards, code chip, table card, mesas, key card, cat menu | `src/style.css` `:root` |
| `--glow-v` | `0 0 18px rgb(168 85 247 / 0.55), 0 0 44px rgb(168 85 247 / 0.3)` | violet neon glow on hover/focus/selected states and music-on | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--glow-r` | `0 0 16px rgb(255 77 109 / 0.55), 0 0 36px rgb(255 77 109 / 0.3)` | primary red button | `src/style.css` `:root` |
| `--neon` | `0 0 12px rgb(216 180 254 / 0.7), 0 0 32px rgb(168 85 247 / 0.8), 0 0 64px rgb(232 121 249 / 0.5)` | big countdown text | `src/style.css` `:root` |
| `--neon-soft` | `0 0 10px rgb(216 180 254 / 0.55), 0 0 26px rgb(168 85 247 / 0.55)` | headings, item name, room code, card word/label, count-num, gen-text | `src/style.css` `:root` |
| `--panel` | `linear-gradient(180deg, var(--surface-2), var(--surface))` | cards, dock, sheets, rows, code chip, panels | `src/style.css` `:root` |

Component shadows / text glows:

| Name | Value | Source |
| --- | --- | --- |
| Button base | `0 2px 0 rgb(0 0 0 / 0.35), inset 0 1px 0 rgb(255 255 255 / 0.06)` | `src/style.css` `.btn`, `.step-btn` |
| Button hover | `var(--glow-v)` | `src/style.css` `.btn:hover` |
| Primary button | `var(--glow-r), inset 0 1px 0 rgb(255 255 255 / 0.2)` | `src/style.css` `.btn.primary` |
| Primary button hover | `0 0 22px rgb(255 77 109 / 0.75), 0 0 48px rgb(255 77 109 / 0.35)` | `src/style.css` `.btn.primary:hover` |
| Field inset | `inset 0 2px 8px rgb(0 0 0 / 0.45)` | `src/style.css` `.field, .redeal-input` |
| Field focus | `inset 0 2px 8px rgb(0 0 0 / 0.45), var(--glow-v)` | `src/style.css` `.field:focus-visible` |
| Word card | `var(--halo), inset 0 1px 0 rgb(255 255 255 / 0.08)`; hover `var(--glow-v), inset 0 1px 0 rgb(255 255 255 / 0.08)` | `src/style.css` `.card` |
| Dock | `0 -12px 40px rgb(0 0 0 / 0.5), 0 -4px 28px rgb(168 85 247 / 0.35)` | `src/style.css` `.dock` |
| Sheet (info / register) | `0 -12px 40px rgb(0 0 0 / 0.5), 0 -4px 28px rgb(168 85 247 / 0.35)` | `src/style.css` `.info-sheet`, `.register-sheet` |
| Topbar | `0 4px 24px rgb(168 85 247 / 0.14)` | `src/style.css` `.topbar` |
| Hub game card | `0 12px 28px rgb(0 0 0 / 0.5), inset 0 1px 0 rgb(255 255 255 / 0.06)` | `src/styles/global.css` `.game-card` |
| Install sheet card | `var(--shadow), var(--glow-v)` | `src/styles/global.css` `.install-sheet__card` |
| Gold ball | `0 10px 30px rgb(247 201 72 / 0.35)` | `src/style.css` `.gen-ball` |
| Gold icon / text glows | `rgb(247 201 72 / 0.4)` (step value), `rgb(247 201 72 / 0.5)` (urgent vote timer), `rgb(247 201 72 / 0.35)` (starter chip, gen icon shadow) | `src/style.css` |
| Green win glow | `0 0 14px rgb(74 222 128 / 0.55)` text-shadow, `0 0 14px rgb(168 85 247 / 0.35)` chosen row / `0 0 14px rgb(168 85 247 / 0.45)` selected chip | `src/style.css` |
| Version badge | `0 1px 2px rgb(0 0 0 / 0.6)` text-shadow | `src/styles/global.css` `.app-version` |
| Room code / countdown | `var(--neon-soft)` text-shadow / `var(--neon)` text-shadow | `src/style.css` `.room-code`, `.countdown` |

## Motion

| Animation / transition | Duration | Easing | Notes | Source |
| --- | --- | --- | --- | --- |
| `screen-in` | `0.25s` | `ease` | translateY `8px→0`, opacity `0→1` | `src/style.css` `.screen` |
| `row-in` | `0.22s` players / `0.25s both` tally | `ease` | translateX `-8px→0`, opacity `0→1` | `src/style.css` `.players li`, `.tally-row` |
| `stage-glow` + `stage-fail` | `5s` / `6.7s` | `ease-in-out` / `linear` | only when motion is allowed; `.screen:not(.home)::before` dims and blinks like a failing neon tube | `src/style.css` `.screen:not(.home)::before` |
| `end-rise` | `0.38s` | `ease` | `both`; stagger: subasta-end children 2/3 `0.06s`/`0.12s`, mesas 2/3 `0.18s`/`0.24s` | `src/style.css` `.subasta-end-main`, `.mesas` |
| `soft` | `1.6s` | `ease-in-out` | opacity `1→0.4→1`, infinite | `src/style.css` `.pulse-soft` |
| `pop` | `0.45s` | `cubic-bezier(0.2, 1.4, 0.4, 1)` | scale `2.2→0.95→1`, opacity `0→1` | `src/style.css` `.countdown.pulse` |
| `quiver` | `0.3s` | `ease` | ±2px translate jitter | `src/style.css` `.count-stack.tick` |
| `blast` | `0.35s` | `ease` | scale `1→3`, opacity `1→0`, forwards | `src/style.css` `.explode` |
| `info-slide-up` | `0.25s` | `ease-out` | translateY `100%→0` | `src/style.css` `.info-sheet` |
| `overlay-in` | `0.2s` | `ease` | opacity `0→1` | `src/style.css` `.register-overlay` |
| `sheet-up` | `0.25s` | `cubic-bezier(0.2, 0.9, 0.3, 1)` | translateY `100%→0` | `src/style.css` `.register-sheet` |
| `sheet-scale` (desktop ≥640px) | `0.25s` | `cubic-bezier(0.2, 0.9, 0.3, 1)` (inherited timing, name overridden) | scale `0.95→1`, opacity `0→1` | `src/style.css` `@media (min-width: 640px)` |
| `gen-drop` | `2.8s` | `cubic-bezier(0.3, 0.7, 0.4, 1)` | gold ball drop/bounce/pop, infinite | `src/style.css` `.gen-ball` |
| `gen-pop` | `2.8s` | default (`ease`) | gold gavel scale/rotate reveal, infinite | `src/style.css` `.gen-icon` |
| `home-glow` + `home-beam-fail` | `5s` / `5.6s` | `ease-in-out` / `linear` | only under no-preference; entry beam breathes and neon-fails | `src/style.css` `.home-beam` |
| `home-neon` + `home-title-fail` | `3.4s` / `5.6s` | `ease-in-out` / `linear` | only under no-preference; home logo shadow pulses and blinks | `src/style.css` `.home .logo` |
| `home-knock` | `2.8s` | `ease-in-out` | gavel hammer rotates −14° / 6°; transform-origin `150px 150px` | `src/style.css` `.gavel-hammer` |
| Button transition | `0.12s` transform, `0.15s` shadow/border/opacity | `ease` | press scale `0.97` | `src/style.css` `.btn` |
| Step button transition | `0.12s` transform, `0.15s` border/shadow | `ease` | press scale `0.95` | `src/style.css` `.step-btn` |
| Card transition | `0.25s` transform, `0.25s` box-shadow | `cubic-bezier(0.2, 1.2, 0.4, 1)` / `ease` | hover translateY `-6px` scale `1.03` only under no-preference; active scale `0.98` | `src/style.css` `.card` |
| Music / install / avatar / chip / field transitions | `0.15s` | `ease` | color, border-color, box-shadow, background | `src/style.css`, `src/styles/global.css` |
| Switch `.swx` / knob | `0.2s` | default | track bg/border; knob transform/bg `1.25rem` travel | `src/style.css` `.swx`, `.swx::after` |
| Game card (hub) | `0.15s` | `ease` | rotate + hover translateY `-3px` on linked cards; focus outline | `src/styles/global.css` `.game-card` |
| Vote timer color | `0.2s` | default | urgent gold state | `src/style.css` `.vote-timer` |

Reduced motion:
- Game (`src/style.css` `@media (prefers-reduced-motion: reduce)`): `.screen`, `.players li`, `.tally-row` `animation: none`; `.countdown.pulse`, `.explode`, `.pulse-soft`, `.count-stack.tick` `animation: none`; `.card`, `.btn`, `.step-btn`, `.music-btn` `transition: none`; `.info-sheet`, `.register-overlay`, `.register-sheet` `animation: none`; `.gen-ball` `display: none`; `.gen-icon` becomes static, opacity 1, animation none.
- Hover lift and stage/neon animations are wrapped in `@media (prefers-reduced-motion: no-preference)`, so reduced motion never runs them.
- Hub (`src/styles/global.css`): `.game-card`, `.game-card:nth-child(n)`, `a.game-card:hover` `transition: none`; hover transform `none`.
- No stagger outside the `end-rise` reduced-motion opt-in.

## Component rules

### Icons
- Lucide SVG only, no emoji anywhere. Raw lucide SVGs carry `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`.
- `.ic` `1.25em`, flex none; `.ic-inline` `1.1em`, `vertical-align: -0.18em`.
- Accent icons: `.crown-gold` `--gold`; `.check-green` `--win`; `.dim` opacity `0.35`; `.card-eye` / `.card-glyph` `2.5em`; `.verdict-glyph` `2.2em`.

### Topbar `.topbar`
- Fixed top edge, flex, align center, gap `0.5rem`; padding `var(--sat) max(1rem, env(safe-area-inset-left)) 0.5rem`; background `rgb(13 11 30 / 0.88)`, `backdrop-filter: blur(8px)`; border-bottom `1px solid var(--line-soft)`; shadow `0 4px 24px rgb(168 85 247 / 0.14)`; `z-index: 10`; `pointer-events: none`, children auto.
- Back action is `.btn.ghost.back` inside the bar (never a floating naked arrow); on the game's end/subasta screens its label is `Salir` with the Lucide `log-out` icon.
- `.topbar .topbar-title`: uppercase, ellipsis, weight 800.
- `.topbar .topbar-code`: monospace, `letter-spacing: 0.2em`, `--lilac`, text-shadow `0 0 12px rgb(168 85 247 / 0.7)`, pushed right; music follows with `0.4rem` margin.
- `.topbar > .music-btn` gets `margin-left: auto` when no code precedes it.

### Music button `.music-btn`
- Round `2.75rem × 2.75rem`, padding 0, radius 50%, `border: 1.5px solid var(--line-soft)` in the game CSS (`rgb(168 85 247 / 0.4)` in hub CSS), background `rgb(0 0 0 / 0.35)`, color `--text-dim`.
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
- Topbar pill inside `.hub-actions`, immediately left of the round `.music-btn` speaker. Inline-flex centered, `flex: none`, gap `0.4rem`, height `2.75rem` (matching the 44px speaker), padding `0 0.9rem`, radius `999px`, border `1.5px solid rgb(168 85 247 / 0.5)`, background `rgb(168 85 247 / 0.1)`, color `--lilac`, font inherit `0.82rem` weight 700, `letter-spacing: 0.04em`, nowrap, cursor pointer; transition color/border-color/box-shadow `0.15s ease`.
- Hover: `--text`, border `--lilac`, `--glow-v`. Focus-visible: `2px solid var(--lilac)` offset 2px. `[hidden] { display: none }`. At `≤360px` the pill becomes icon-only (width `2.75rem`, padding 0, `.install-btn__label { display: none }`) while keeping its `aria-label`.
- Markup renders the Lucide `download` icon inside `.install-btn__icon` (`inline-flex; color: currentColor;`; svg `1.05rem`) followed by the label «Instalar» and `aria-label="Instalar app"`. It stays hidden until Chrome fires `beforeinstallprompt` (deferred prompt captured) or on iOS Safari (share-sheet hint); installed/standalone hides it.

### iOS install sheet `.install-sheet`
- Fixed overlay `inset: 0`, `z-index: 40`, grid `place-items: end center`, padding `1rem 1rem calc(var(--sab) + 1rem)`, background `rgb(13 11 30 / 0.72)`, `backdrop-filter: blur(6px)`.
- `.install-sheet__card`: width `min(100%, 24rem)`, grid centered, gap `0.85rem`, padding `1.35rem 1.25rem 1.2rem`, radius `var(--radius)` (18px in hub scope), border `1.5px solid var(--violet)`, background `linear-gradient(160deg, var(--surface-2), var(--surface))`, shadow `var(--shadow), var(--glow-v)`, centered text.
- `.install-sheet__icon`: `3rem` circle, `--lilac` color, `rgb(168 85 247 / 0.16)` background; contains the Lucide `share` SVG (`1.5rem`). `.install-sheet__text`: exact string `Toca Compartir y luego "Agregar a inicio"`. `.install-sheet__close`: min-height `2.75rem`, padding `0.55rem 1.2rem`, radius `999px`, border `1.5px solid rgb(168 85 247 / 0.5)`, transparent background, `--lilac`, `0.85rem` weight 700; hover `--text` + `--lilac` border; focus-visible lilac 2px offset 2px. Label «Cerrar».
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
- Sticky top 0, `z-index: 10`, flex space-between, `flex-wrap: nowrap`, gap `1rem`, padding `0.9rem 1.25rem`, background `rgb(13 11 30 / 0.72)`, `backdrop-filter: blur(12px)`, border-bottom `1px solid rgb(244 242 255 / 0.08)`.
- `.hub-brand`: inline-flex, `min-width: 0`, gap `0.6rem`, `--text`, weight 800, uppercase, `letter-spacing: 0.1em`, `0.8rem`; `.hub-brand__name` truncates with ellipsis if ever needed; `.hub-brand__mark` color `--accent`, svg `1.4em`.
- `.hub-actions`: flex row, `flex: none`, gap `0.5rem`, `margin-left: auto`; holds the install pill immediately left of the music button. Brand + pill + speaker stay on one row at 320 and 390 wide.

### Hub hero `.hero`
- Left-aligned editorial block: padding `1.2rem 0.2rem 1rem`; `.kicker` rotated pill (accent); `.hero__title` gradient text from `--text` to `--accent`; `.hero__sub` dim, max-width `34rem`, slight `-0.6deg` tilt.
- `.hub` max-width `720px`, margin auto, padding `2rem 1.25rem 4rem`.

### Hub game cards `.games` / `.game-card`
- `.games` margin-top `1.4rem`; `.games__title` uppercase dim; `.games__grid` grid gap `1.1rem`; at ≥640px two equal columns and `.game-card--soon` spans both.
- `.game-card`: flex, align center, min-width 0, gap `0.85rem`, padding `1.1rem 1.2rem`, radius `12px`, background `linear-gradient(160deg, var(--surface-2), var(--surface))`, border `1.5px solid var(--surface-3)`, shadow `0 12px 28px rgb(0 0 0 / 0.5), inset 0 1px 0 rgb(255 255 255 / 0.06)`, no underline, color `--text`, transition transform `0.15s ease`.
- Sticker rotations: child 1 `rotate(-1.3deg)`, child 2 `rotate(1.2deg)`, child 3 `rotate(-0.7deg)`. Linked cards hover `translateY(-3px)` keeping their rotation. `a.game-card:focus-visible` `outline: 2px solid var(--accent-2); outline-offset: 3px`.
- `.game-card__icon`: `3rem` grid box, flex none, radius `10px`, color `--accent`, background `rgb(255 77 109 / 0.12)`; svg `1.5rem`; gold variant `--gold` / `rgb(247 201 72 / 0.12)`.
- `.game-card__body`: flex column, gap `0.1rem`, min-width 0. `.game-card__name` weight 900 uppercase; `.game-card__desc` dim `0.83rem`.
- `.game-card__cta`: `margin-left: auto`, flex none, padding `0.5rem 0.8rem`, radius `4px`, weight 800, `0.78rem`, uppercase, `letter-spacing: 0.06em`, color `#0d0b1e`, background `--accent-2` — label «Jugar».
- `.game-card--soon`: opacity `0.55`, `pointer-events: none`; icon `--text-dim` / `rgb(244 242 255 / 0.06)`; `.game-card__badge`: `margin-left: auto`, padding `0.45rem 0.8rem`, radius `4px`, `0.72rem` weight 800 uppercase, `--text-dim`, border `1.5px dashed rgb(244 242 255 / 0.14)`.

### Version badge `.app-version`
- Fixed bottom center, `left: 50%`, `bottom: calc(var(--sab) + 0.0625rem)`, `transform: translateX(-50%)`, `z-index: 3`, `pointer-events: none`, `user-select: none`, mono `ui-monospace, SFMono-Regular, Menlo, monospace`, `0.625rem`, `line-height: 1`, `letter-spacing: 0.04em`, `--text-dim`, nowrap, text-shadow `0 1px 2px rgb(0 0 0 / 0.6)`. At ≤700px height: `bottom: var(--sab)`, `0.5rem`, `line-height: 0.7`.
- Text is `v<package.json version>` — currently `v2.3.0` — and the node is `aria-hidden`, non-interactive, mounted once on `body` by `src/app-version.js`; both hub layout and game UI mount it.

### Avatars
- `.player-dot`: inline-block `0.6rem` circle, margin-right `0.4rem`, vertical-align middle, ring `0 0 0 2px rgb(255 255 255 / 0.08)`. Color comes from `colorFor(player.id)` over the 8-color palette in `src/avatar.js`.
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
- The impostor card must look identical to every other revealed card — same frame, glow, border; only the words differ. `.word` `1.9rem` 900 `--neon-soft`; `.impostor-label` `1.7rem` 900 `letter-spacing: 0.12em`; `.card-sub` `0.8rem` `rgb(255 255 255 / 0.75)`; `.tap-hint` `--lilac` `0.9rem`. `.card-rules` grid gap `0.2rem`, centered, max-width `22rem`; `.card-companions` lilac `0.8rem`.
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
- `.end-actions`: grid gap `.55rem`, width 100%, max-width `520px`, margin auto; buttons full width min-height `3.15rem`. «Volver a la sala» is primary; the topbar carries the discreet «Salir».
- Motion: under `prefers-reduced-motion: no-preference`, children of `.subasta-end-main` and `.mesas > .mesa` run `end-rise 0.38s ease both` with the stagger listed in Motion.

### Generating overlay (AI catalog)
- `.gen-overlay`: fixed inset 0, `z-index: 200`, grid centered, background `radial-gradient(ellipse 60% 40% at 50% 50%, rgb(168 85 247 / 0.28), transparent 70%), rgb(13 11 30 / 0.86)`, `backdrop-filter: blur(10px)`.
- `.gen-stage`: relative grid centered gap `0.9rem`. `.gen-ball`: `56px` circle, radial gold `circle at 35% 30%, #ffe9a3, var(--gold) 60%, #a97b0d`, shadow `0 10px 30px rgb(247 201 72 / 0.35)`, `gen-drop 2.8s cubic-bezier(0.3, 0.7, 0.4, 1) infinite`. `.gen-icon`: absolute top `-4px`, `64px`, gold, opacity 0, `gen-pop 2.8s infinite`, `drop-shadow(0 0 12px rgb(247 201 72 / 0.6))`; svg 100%. `.gen-ground`: `120px × 4px` pill, `--violet`, `--glow-v`. `.gen-text`: `1rem` weight 700 `letter-spacing: 0.04em`, `--neon-soft`.

### Screen diagnostics `.vp-diag`
- Internal only, never part of the UI: fixed top strip (`inset: 0.5rem 0.5rem auto 0.5rem`), `z-index: 9999`, max-height `80vh`, overflow auto, mono `11px`, line-height 1.4, `#0d0b1e` on `#f4f2ff`, `2px solid var(--violet)` border, radius `8px`, padding `.55rem .65rem`, shadow `0 0 0 2px #0d0b1e, 0 12px 40px rgb(0 0 0 / 0.6)`, pointer cursor; long-press on the music button opens it.

## Accessibility

- Contrast targets: WCAG AA for text on all surfaces; `--violet-lit` exists specifically for small text (`T` column) because `--violet` is only 4.1:1 on panel surfaces.
- Focus visible: `outline: 2px solid var(--lilac); outline-offset: 2px` across buttons, fields, chips, cards, steps, music, install controls; hub linked game card uses `2px solid var(--accent-2)` offset 3px. Fields also change border to `--lilac` and add `--glow-v`.
- Error/notice text never uses red: gold (`--gold`) or lilac (`--lilac`) only.
- Semantic landmarks and labels; custom controls expose state via `aria-pressed`, `aria-checked`, `aria-selected`, `aria-expanded`, `role="status"` / `role="alert"`; icon-only controls (music, close, step buttons) have `aria-label`.
- Reduced motion: game disables animation/transitions and hides the falling ball, showing the static gavel; hub disables game-card transitions/transforms; hover lift and stage/neon animations are opt-in under `prefers-reduced-motion: no-preference`.
- Touch targets: primary controls ≥ `2.75rem`–`3.25rem`; icon buttons `2.75rem`; install button/close `2.75rem`; small chips min-height `2.8rem`.
- Long content: `overflow-wrap: anywhere` on item name, mesa name, character name; stage scrolls while dock stays fixed; table cells use fixed criteria columns on narrow screens.

## History

Changes vs. the previous capture (values that were stale, added, or corrected):

- Neon palette added: `--violet`, `--lilac`, `--magenta`, `--violet-lit`, `--line`, `--line-soft`, plus glow/shadow tokens `--halo`, `--glow-v`, `--glow-r`, `--neon`, `--neon-soft`, `--panel`, `--radius-sticker`, `--radius-btn`, and safe-area/topbar tokens `--sat`, `--sab`, `--edge-nav`, `--topbar-h`.
- Body background: previous capture listed pink/cyan layers as the game background. Current `src/style.css` paints violet/magenta layers; the hub `src/styles/global.css` still paints pink/cyan. Both are recorded.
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

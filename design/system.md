# Mesa de Juegos — Design System

Synced from the current CSS sources. Only values present in the sources are recorded; nothing is invented.

Sources (READ-ONLY):
- `src/style.css` — Impostor/Subasta game SPA tokens + components.
- `src/styles/global.css` — Mesa de Juegos hub shell.

Scope notes:
- No `[data-theme]` or `@theme` blocks exist — only `:root`.
- The two `:root` blocks disagree on two shared tokens: `--radius` and `--shadow` (see their tables). Hub `:root` declares only 7 custom properties; the rest are game-only, and the hub uses literals where it needs them.

## Colors

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--bg` | `#0d0b1e` | App + hub background (deep indigo-black) | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--surface` | `#16122e` | Cards, buttons, rows, sheets base | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--surface-2` | `#1f1a45` | Raised surfaces, borders, sheets, menu bg | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--surface-3` | `#2a2358` | Strong borders, hover borders, divider/menu bg | `src/style.css` `:root` (game only) |
| `--accent` | `#ff4d6d` | Primary action, errors, logo gradient stop | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--accent-deep` | `#c9184a` | Primary border / deep gradient stop | `src/style.css` `:root` (game only) |
| `--accent-2` | `#4dc9ff` | Secondary accent (cyan): focus, counts, room code, CTA pill | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--gold` | `#f7c948` | Prices, warnings, selected bids, host crown | `src/style.css` `:root` (game only) |
| `--win` | `#4ade80` | Success: copied flag, win verdict, money left | `src/style.css` `:root` (game only) |
| `--text` | `#f4f2ff` | Primary text | `src/style.css` `:root`; `src/styles/global.css` `:root` |
| `--text-dim` | `#9b94c0` | Hints, labels, dim icons | `src/style.css` `:root`; `src/styles/global.css` `:root` |

Hub literals (hub `:root` has no `--gold` / `--win`, so the shell hard-codes them):
- `#f7c948` / `rgb(247 201 72 / 0.12)` — `.game-card__icon--gold` (gold icon box).
- `#0d0b1e` — `.game-card__cta` text (equals `--bg`), on `--accent-2` background.

Game literals worth knowing:
- Difficulty dots `.level-dot` default `#888`; `.level-easy` `#4ade80`, `.level-medium` `#facc15`, `.level-hard` `#f87171`.
- Gold sphere `.gen-ball`: `radial-gradient(circle at 35% 30%, #ffe9a3, var(--gold) 60%, #a97b0d)`.
- Tier/status tints (derived from tokens): popular `rgba(74,222,128,.15)` (win), medio `rgba(77,201,255,.15)` (accent-2), sabotaje `rgba(255,77,109,.15)` (accent); `.player-chip.selected` `rgba(247,201,72,.1)` (gold).
- Alpha overlays recur as `rgb(255 255 255 / …)` (light sheen) and `rgb(0 0 0 / …)` (depth/backdrop).

## Background depth

Body paints three fixed layers (never a flat wash), always `background-attachment: fixed`.

Game (`src/style.css` `body`):
1. Pink radial top-center: `radial-gradient(1200px 500px at 50% -10%, rgb(255 77 109 / 0.13), transparent 60%)`
2. Cyan radial bottom-right: `radial-gradient(900px 400px at 85% 110%, rgb(77 201 255 / 0.07), transparent 55%)`
3. Bottom-up vignette: `linear-gradient(transparent, rgb(0 0 0 / 0.35))`

Hub (`src/styles/global.css` `body`):
1. Pink radial top-center: `radial-gradient(1100px 480px at 50% -12%, rgb(255 77 109 / 0.16), transparent 60%)`
2. Cyan radial bottom-right: `radial-gradient(800px 420px at 88% 108%, rgb(77 201 255 / 0.1), transparent 55%)`
3. Bottom-up vignette: `linear-gradient(transparent, rgb(0 0 0 / 0.35))`

## Typography

Font stacks:
- Body/UI: `system-ui, -apple-system, sans-serif` (`src/style.css`, `src/styles/global.css` `html,body`).
- Monospace: `ui-monospace, monospace` (`.room-code`, `.mono`, `.topbar-code`).

| Element | Size | Weight | Notes | Source |
| --- | --- | --- | --- | --- |
| Game logo `.logo` | `clamp(2.5rem, 12vw, 4rem)` | heading weight | `linear-gradient(180deg, var(--text) 20%, var(--accent) 95%)`, letter-spacing `0.08em` | `src/style.css` `.logo` |
| Hub hero `.hero__title` | `clamp(1.9rem, 6vw, 2.8rem)` | (line-height `1.05`) | `linear-gradient(90deg, var(--text), var(--accent-2))`, clip text | `src/styles/global.css` `.hero__title` |
| Item name `.item-name` | `2.2rem` | 800 | Subasta item title | `src/style.css` `.item-name` |
| Verdict `.verdict h3` | `1.5rem` | — | win = `--win`, lose = `--accent` | `src/style.css` `.verdict` |
| Register title | `1.15rem` (→`1.3rem` desktop) | 700 | centered | `src/style.css` `.register-title` |
| Section title `.games__title` | `1rem` | — | uppercase, letter-spacing `0.14em`, `--text-dim` | `src/styles/global.css` `.games__title` |
| Body | `1rem` | 400 | — | both `html,body` |
| Button label | `1.05rem` | — | — | `src/style.css` `.btn` |
| Hint `.hint`, `.footnote` | `0.85rem` | 400 | `--text-dim`; `.hint.warn` = `--gold` | `src/style.css` |
| Category chip `.cat-chip` | `0.94rem` | — | pill | `src/style.css` `.cat-chip` |
| Room code `.room-code` | `3rem` | 700 | mono, letter-spacing `0.3em`, `--accent-2`, cyan glow | `src/style.css` `.room-code` |
| Room code in chip `.code-chip .room-code` | `2.2rem` | 700 | mono | `src/style.css` `.code-chip` |
| Code field `.field.code` | `2rem` | — | mono, letter-spacing `0.3em` | `src/style.css` `.field.code` |

## Spacing

| Context | Value | Source |
| --- | --- | --- |
| Screen padding (game) | `4.2rem 1.5rem 2rem` | `src/style.css` `.screen` |
| Hub padding | `3rem 1.25rem 4rem` | `src/styles/global.css` `.hub` |
| Button padding | `0.9rem 1.25rem` | `src/style.css` `.btn` |
| Field padding | `0.95rem 1rem` | `src/style.css` `.field` |
| Item card padding | `2rem 1.5rem` | `src/style.css` `.item-card` |
| Sheet padding (info / register) | `1.2rem 1.1rem` / `1.5rem 1.25rem` | `src/style.css` `.info-sheet`, `.register-sheet` |
| Screen section gap | `1rem` | `src/style.css` `.screen` |
| Hub game grid gap | `1rem` | `src/styles/global.css` `.games__grid` |
| Config rail gap | `1.4rem` | `src/style.css` `.config .rail` |
| Players list gap | `0.5rem` | `src/style.css` `.players` |
| Category chips gap | `0.5rem` | `src/style.css` `.cat-chips` |
| Action / vote stack gap | `0.8rem` | `src/style.css` `.actions`, `.vote-list` |

## Radius

| Token / context | Value | Usage | Source |
| --- | --- | --- | --- |
| `--radius` (game) | `16px` | buttons, fields, sheets, item card | `src/style.css` `:root` |
| `--radius` (hub) | `18px` | hub game cards | `src/styles/global.css` `:root` |
| Word card `.card`, `.lcard` | `20px` | playing card | `src/style.css` `.card`, `.lcard` |
| Game-card icon box | `14px` | hub icon | `src/styles/global.css` `.game-card__icon` |
| Compact row / tally / stats / cell / step-btn | `12px` | compact surfaces | `src/style.css` `.players.compact li`, `.tally-row`, `.stats`, `.cell`, `.step-btn` |
| Checkbox `.check-box` | `6px` | check square | `src/style.css` `.check-box` |
| Dropdown option `.cat-option` | `0.6rem` | menu items | `src/style.css` `.cat-option` |
| Pills / chips / toggles | `999px` | badges, chips, switch track | `src/style.css`, `src/styles/global.css` |

## Shadows

| Name | Value | Source |
| --- | --- | --- |
| `--shadow` (game) | `0 10px 34px rgb(0 0 0 / 0.5)` | `src/style.css` `:root` |
| `--shadow` (hub) | `0 18px 40px rgb(0 0 0 / 0.45)` | `src/styles/global.css` `:root` |
| Button shadow | `0 2px 0 rgb(0 0 0 / 0.35), inset 0 1px 0 rgb(255 255 255 / 0.06)` | `src/style.css` `.btn` |
| Button pressed | `0 1px 0 rgb(0 0 0 / 0.35), inset 0 2px 6px rgb(0 0 0 / 0.3)` | `src/style.css` `.btn:active` |
| Primary glow | `0 4px 16px rgb(255 77 109 / 0.35), inset 0 1px 0 rgb(255 255 255 / 0.2)` | `src/style.css` `.btn.primary` |
| Word card / lcard | `0 16px 40px rgb(0 0 0 / 0.55), inset 0 1px 0 rgb(255 255 255 / 0.08)` | `src/style.css` `.card`, `.lcard` |
| Inset field | `inset 0 2px 8px rgb(0 0 0 / 0.35)` | `src/style.css` `.field` |
| Room code glow (cyan) | `0 0 24px rgb(77 201 255 / 0.35)` | `src/style.css` `.room-code` text-shadow |
| Countdown glow (pink) | `0 6px 40px rgb(255 77 109 / 0.4)` | `src/style.css` `.countdown` text-shadow |
| Menu drop | `0 12px 32px rgb(0 0 0 / 0.5)` | `src/style.css` `.cat-menu` |
| Sheet (register) | `0 -12px 40px rgb(0 0 0 / 0.5)` | `src/style.css` `.register-sheet` |
| Gold ball glow | `0 10px 30px rgb(247 201 72 / 0.35)` | `src/style.css` `.gen-ball` |

## Motion

| Animation / transition | Duration | Easing | Notes | Source |
| --- | --- | --- | --- | --- |
| `screen-in` | `0.25s` | `ease` | translateY `8px→0`, opacity `0→1` | `src/style.css` `.screen` |
| `row-in` | `0.22s` (players) / `0.25s` (tally) | `ease` | translateX `-8px→0` | `src/style.css` `.players li`, `.tally-row` |
| Button transition | `0.12s` transform, `0.15s` shadow/border/opacity | `ease` | press scale `0.97` | `src/style.css` `.btn` |
| Card transition | `0.25s` transform, `0.3s` background | `cubic-bezier(0.2, 1.2, 0.4, 1)` / `ease` | hover translateY `-6px` scale `1.03` | `src/style.css` `.card` |
| `pop` (countdown) | `0.45s` | `cubic-bezier(0.2, 1.4, 0.4, 1)` | scale `2.2→0.95→1` | `src/style.css` `.countdown.pulse` |
| `quiver` (tick) | `0.3s` | `ease` | ±2px translate jitter | `src/style.css` `.count-stack.tick` |
| `blast` (explode) | `0.35s` | `ease` | scale `1→3`, opacity→0, forwards | `src/style.css` `.explode` |
| `soft` (pulse) | `1.6s` | `ease-in-out` | opacity `1→0.4→1`, infinite | `src/style.css` `.pulse-soft` |
| `info-slide-up` | `0.25s` | `ease-out` | translateY `100%→0` | `src/style.css` `.info-sheet` |
| `overlay-in` | `0.2s` | `ease` | opacity `0→1` | `src/style.css` `.info-overlay`, `.register-overlay` |
| `sheet-up` (register) | `0.25s` | `cubic-bezier(0.2, 0.9, 0.3, 1)` | translateY `100%→0` | `src/style.css` `.register-sheet` |
| `sheet-scale` (register desktop) | `0.25s` | — | scale `0.95→1`, opacity `0→1` | `src/style.css` `@media (min-width: 640px)` |
| Switch `.swx` | `0.2s` | (default) | track bg/border + knob transform | `src/style.css` `.swx`, `.swx::after` |
| Checkbox `.check-box` | `0.15s` | `ease` | bg/border | `src/style.css` `.check-box` |
| Game card (hub) | `0.15s` | `ease` | translateY `-2px`, border-color | `src/styles/global.css` `.game-card` |
| `gen-drop` (ball) | `2.8s` | `cubic-bezier(0.3, 0.7, 0.4, 1)` | bounce, infinite | `src/style.css` `.gen-ball` |
| `gen-pop` (icon) | `2.8s` | (default) | scale/rotate reveal, infinite | `src/style.css` `.gen-icon` |

Reduced motion:
- Game disables everything: `.screen`, `.players li`, `.tally-row`, `.countdown.pulse`, `.explode`, `.pulse-soft`, `.count-stack.tick` → `animation: none`; `.card`, `.btn` → `transition: none`; `.info-sheet`, `.register-overlay`, `.register-sheet` → `animation: none`; `.gen-ball` → `display: none` (static `.gen-icon` shown).
- Hub has **no** `prefers-reduced-motion` rule in `src/styles/global.css` — the `.game-card` transition is not disabled there.
- No stagger is used in either source.

## Component rules

### Buttons `.btn`
- Inline-flex, gap `0.55rem`, padding `0.9rem 1.25rem`, radius `var(--radius)` (16px).
- Border `1px solid var(--surface-3)`; background `linear-gradient(rgb(255 255 255 / 0.05), rgb(0 0 0 / 0.12)), var(--surface)`; button shadow.
- Hover: `border-color: var(--accent-2)`. Active: `transform: scale(0.97)` + pressed shadow. Focus-visible: `outline: 2px solid var(--accent-2); outline-offset: 2px`. Disabled: `opacity: 0.45; cursor: not-allowed`.
- `.primary`: background `linear-gradient(rgb(255 255 255 / 0.16), transparent), var(--accent)`; border `var(--accent-deep)`; primary glow.
- `.ghost`: transparent background, transparent border, no shadow. `.ghost.back`: `--text-dim`, padding `0.55rem 0.85rem`, min-height `2.8rem`, hover → `--text`.

### Form fields `.field`
- Width `min(100%, 20rem)`, padding `0.95rem 1rem`, radius `var(--radius)`, border `1px solid var(--surface-2)`, background `rgb(0 0 0 / 0.28)`, font-size `1.1rem`, centered, inset shadow.
- Focus-visible: `outline: none; border-color: var(--accent-2)`.

### Checkbox `.check` / `.check-box`
- Hidden native input + custom box `1.3rem`, radius `6px`, border `1.5px solid var(--surface-3)`, background `rgb(0 0 0 / 0.3)`.
- Checked: background `var(--accent)`, border `var(--accent-deep)`, mark color `var(--bg)`.
- Focus-visible: `outline: 2px solid var(--accent-2); outline-offset: 2px`.

### Switch `.public` / `.swx`
- Track `3rem × 1.7rem` pill, background `rgb(0 0 0 / 0.4)`, border `1px solid var(--surface-3)`.
- Knob (`::after`) `1.25rem`, `--text-dim`; checked: translateX `1.25rem`, `--accent-2`, track `rgb(77 201 255 / 0.25)`, border `--accent-2`.
- Focus-visible: outline `2px` accent-2.

### Lever `.lever` (impostor count)
- Buttons `flex: 1`, height `3.4rem`; gauge `flex: 2.2`, font-size `1.6rem` weight 800, `--accent` when `.danger`.

### Category chips `.cat-chip`
- Pill (`999px`), border `1px solid var(--surface-3)`, background `rgb(0 0 0 / 0.3)`, color `--text-dim`, min-height `2.8rem`.
- `[aria-pressed="true"]`: color `--text`, border `--accent-2`, background `rgb(77 201 255 / 0.12)`, inset ring `0 0 0 1px rgb(77 201 255 / 0.3)`.
- Focus-visible: outline accent-2.

### Custom select `.cat-select` / `.cat-menu`
- Trigger: radius `var(--radius)`, border `1px solid var(--surface-3)`, background `rgb(0 0 0 / 0.3)`; caret `0.5rem` rotated 45°, flips to `-135°` when `[aria-expanded="true"]`.
- Menu: radius `var(--radius)`, background `var(--surface-2, #1b1b2f)`, shadow menu drop.
- Option: radius `0.6rem`; hover/focus `rgb(255 255 255 / 0.06)`; `[aria-selected="true"]` `rgb(77 201 255 / 0.12)`.

### Players list `.players`
- Row: `linear-gradient(rgb(255 255 255 / 0.04), transparent), var(--surface)`, border `1px solid var(--surface-2)`, radius `var(--radius)`, padding `0.65rem 1rem`, `row-in` animation.
- `.compact` rows: padding `0.45rem 0.8rem`, radius `12px`, font-size `0.95rem`.
- `.player-dot`: `0.6rem` circle, ring `0 0 0 2px rgba(255,255,255,0.08)`.

### Word card `.card` (Impostor)
- Width `min(72vw, 16rem)`, aspect-ratio `2.5 / 3.5`, radius `20px`.
- Background `linear-gradient(160deg, var(--surface-2), var(--surface))`, border `1.5px solid var(--surface-3)`, card shadow.
- Face-down/revealed: repeating diagonal stripes `rgb(255 255 255 / 0.02–0.03)` over the gradient.
- Hover translateY `-6px` scale `1.03`; active scale `0.98`; focus-visible outline accent-2 offset `3px`.
- `.word` `1.7rem` 800; `.impostor-label` `1.7rem` 900 letter-spacing `0.12em`; `.card-sub` `0.8rem` `rgb(255 255 255 / 0.7)`.
- The impostor card looks identical to every revealed card — no glow/border difference, only the words differ.

### Countdown
- `.countdown`: `clamp(7rem, 42vw, 13rem)`, weight 900, `--accent`, tabular-nums, pink text-shadow glow.
- `.pulse` runs `pop`; `.count-stack.tick` runs `quiver`.

### Info sheet (Wikipedia)
- Overlay `rgb(0 0 0 / 0.45)`; sheet max-width `480px`, top radius, background `var(--surface-2)`, `var(--shadow)`, `info-slide-up`.
- Close button: `2rem` circle, `var(--surface-3)`.

### Register sheet (Subasta)
- Overlay `rgb(0 0 0 / 0.55)`; sheet max-width `480px` (`540px` desktop), `linear-gradient(180deg, var(--surface-2), var(--surface))`, top radius, `0 -12px 40px` shadow.
- Player chips: pill, selected = gold border + `rgba(247,201,72,.1)` background.
- Price stepper `.step-btn`: `3rem` (`3.5rem` desktop), radius `12px`; `.minus` `--accent`; `.step-value` `2rem` 800 `--gold`.

### Subasta screen
- Order chips `.order-chip`: pill, `--surface-2`, border `rgb(244 242 255 / 0.1)`; `.starter` gold border + ring.
- Tier chips `.tier`: uppercase `0.7rem` 700; `.popular` win tint, `.medio` cyan tint, `.sabotaje` accent tint.
- Item card `.item-card`: `2rem 1.5rem`, gradient surface-2→surface, radius, `var(--shadow)`.
- Table card `.table-card`: gradient surface-2→surface, radius, padding `1rem`, horizontal scroll.
- Slots `.slot`: `12px` square radius `4px`, `--surface-3`; `.full` `--accent-2`.
- Money colors: `.money-out` `--accent`, `.money-left` `--win`; `.phase-badge` `--surface-3` bg, `--accent-2` text.

### Hub header `.hub-header`
- Sticky, background `rgb(13 11 30 / 0.72)`, `backdrop-filter: blur(12px)`, border-bottom `1px solid rgb(244 242 255 / 0.08)`.
- Brand mark `.hub-brand__mark` color `--accent`.

### Hub game card `.game-card`
- Flex, gap `1rem`, padding `1.1rem 1.25rem`, radius `var(--radius)` (18px), `linear-gradient(180deg, var(--surface-2), var(--surface))`, border `1px solid rgb(244 242 255 / 0.09)`, `var(--shadow)`.
- Hover: translateY `-2px`, border `rgb(77 201 255 / 0.5)`.
- Icon box `3rem` radius `14px`, color `--accent`, background `rgb(255 77 109 / 0.12)`; gold variant `#f7c948` / `rgb(247 201 72 / 0.12)`.
- CTA pill: `--accent-2` background, dark text `#0d0b1e`, radius `999px`.
- `.game-card--soon`: opacity `0.55`, `pointer-events: none`, badge variant `rgb(244 242 255 / 0.14)`.

### Topbar (game) `.topbar`
- Fixed, background `var(--bg)`, border-bottom `1px solid var(--surface-2)`, safe-area-inset padding, `z-index: 10`.
- Back button is a ghost button in the bar, never a floating naked arrow.

### Chips & badges (generic)
- `rgb(0 0 0 / 0.3)` background, border `1px solid var(--surface-2)`, radius `999px`.
- `.player-count-badge` / `.waiting-chip`: padding `0.45rem 1rem`, `--text-dim`.

### Icons
- Lucide SVG only, no emoji anywhere. Default `fill: none; stroke: currentColor; stroke-width: 2`.
- `.ic`: `1.25em`, flex none. `.ic-inline`: `1.1em`, `vertical-align: -0.18em`.
- Accent icons use `--accent-2`; `.crown-gold` → `--gold`; `.check-green` → `--win`; `.card-glyph`/`.card-eye` → `2.5em`; `.verdict-glyph` → `2.2em`.

## Accessibility

- Contrast targets: WCAG AA for text on all surfaces.
- Focus visible: `outline: 2px solid var(--accent-2); outline-offset: 2px` (3px on `.card`); field focus uses `border-color` instead of outline.
- Reduced motion: game disables all animation/transitions; hub currently does not declare a rule (gap to close in T2/T4).
- Semantic landmarks and labels; custom controls expose state via `aria-pressed` / `aria-selected` / `aria-expanded`.

## History

Changes vs. the previous capture (values that were stale or removed):

- `--shadow` was recorded as a single `0 18px 40px rgb(0 0 0 / 0.45)` (the hub value). The game `:root` now declares `0 10px 34px rgb(0 0 0 / 0.5)`; both are recorded separately above.
- `--radius` was recorded as `16px` with a separate "(hub) 18px" note; kept, now with explicit source paths.
- Background depth: previous capture listed only the hub gradients (`1100px 480px … 0.16` / `800px 420px … 0.1`). The game now uses `1200px 500px … 0.13` / `900px 400px … 0.07`; both are recorded.
- Topbar: previous capture said the topbar uses `rgb(13 11 30 / 0.72)` + blur. The game `.topbar` is now solid `var(--bg)` with `border-bottom: 1px solid var(--surface-2)`; blur belongs only to the hub `.hub-header`.
- Display/logo: previous capture recorded only `clamp(1.9rem, 6vw, 2.8rem)` (hub hero). The game `.logo` is now `clamp(2.5rem, 12vw, 4rem)` with a `180deg` text→accent gradient; both are recorded.
- Room code: previous capture said `2–3rem`; actual values are `.room-code` `3rem`, `.code-chip .room-code` `2.2rem`, `.field.code` `2rem`.
- Cards: previous capture described a generic `min(100%, 22rem)` card that no longer exists in `src/style.css`; the current `.card` is the Impostor word card (aspect-ratio `2.5/3.5`, radius `20px`). The `22rem`/`20rem` widths now belong to `.fld`/`.result`/`.field` etc., captured under Component rules.
- Added tokens absent from the previous capture: word-card/lcard shadow, countdown glow, menu drop, register sheet shadow, gold ball glow, difficulty-dot colors, lever, switch, checkbox, custom select, price stepper, info/register sheets, and the full motion table (pop/quiver/blast/sheet-up/gen-drop etc.).

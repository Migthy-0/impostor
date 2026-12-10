# Mesa de Juegos — Design System

Sources: `src/style.css` (game tokens), `src/styles/global.css` (hub shell).

## Colors

| Token | Value | Usage |
| --- | --- | --- |
| `--bg` | `#0d0b1e` | App background (deep indigo-black) |
| `--surface` | `#16122e` | Cards, buttons base |
| `--surface-2` | `#1f1a45` | Card borders, raised surfaces |
| `--surface-3` | `#2a2358` | Hover borders, strong borders |
| `--accent` | `#ff4d6d` | Primary action (pink/red) |
| `--accent-deep` | `#c9184a` | Primary border/deep gradient stop |
| `--accent-2` | `#4dc9ff` | Secondary accent (cyan): icons, counts, focus |
| `--gold` | `#f7c948` | Host crown, prices, warnings |
| `--win` | `#4ade80` | Success (copied check, win verdict, money left) |
| `--text` | `#f4f2ff` | Primary text |
| `--text-dim` | `#9b94c0` | Hints, labels, dim icons |

Source: `src/style.css` `:root`, `src/styles/global.css` `:root`.

## Background depth

Body paints three fixed layers:
1. Pink radial glow top-center: `radial-gradient(1100px 480px at 50% -12%, rgb(255 77 109 / 0.16), transparent 60%)`
2. Cyan radial glow bottom-right: `radial-gradient(800px 420px at 88% 108%, rgb(77 201 255 / 0.1), transparent 55%)`
3. Bottom-up black vignette: `linear-gradient(transparent, rgb(0 0 0 / 0.35))`

Never present screens as flat color washes. Always use `background-attachment: fixed`.

## Typography

| Element | Size | Weight | Notes |
| --- | --- | --- | --- |
| Display/logo | `clamp(1.9rem, 6vw, 2.8rem)` | 700–900 | Gradient text |
| Room code | `2–3rem` | 700 | Monospace, letter-spacing 0.3em |
| Section titles | `1rem` | 600 | Uppercase, letter-spacing 0.14em, dim |
| Body | `1rem` | 400 | — |
| Hints | `0.85–0.95rem` | 400 | `--text-dim` |
| Chips/badges | `0.8–0.9rem` | 600 | — |

Font stack: `system-ui, -apple-system, sans-serif`.

## Spacing

| Context | Value |
| --- | --- |
| Screen padding | `4.2rem 1.5rem 2rem` (topbar clearance) |
| Hub padding | `3rem 1.25rem 4rem` |
| Card padding | `1.1rem 1.25rem` |
| Button padding | `0.9rem 1.25rem` |
| Gap (screen sections) | `1rem` |
| Gap (card grid) | `1rem` |

## Radius

| Token | Value | Usage |
| --- | --- | --- |
| `--radius` | `16px` | Game cards, buttons |
| `--radius` (hub) | `18px` | Hub game cards |
| Chips/pills | `999px` | Badges, toggles |
| Small elements | `12px` | Compact rows, inputs |

## Shadows

| Token | Value |
| --- | --- |
| `--shadow` | `0 18px 40px rgb(0 0 0 / 0.45)` |
| Button shadow | `0 2px 0 rgb(0 0 0 / 0.35), inset 0 1px 0 rgb(255 255 255 / 0.06)` |
| Primary glow | `0 4px 16px rgb(255 77 109 / 0.35)` |
| Cyan glow | `0 0 24px rgb(77 201 255 / 0.35)` |
| Inset field | `inset 0 2px 8px rgb(0 0 0 / 0.35)` |

## Motion

| Animation | Duration | Easing | Notes |
| --- | --- | --- | --- |
| Screen-in | `0.25s` | `ease` | translateY 8px→0, opacity 0→1 |
| Row-in | `0.22s` | `ease` | translateX -8px→0 |
| Button hover | `0.15s` | `ease` | border-color, transform |
| Card hover | `0.15s` | `ease` | translateY -2px |
| Countdown pulse | `0.45s` | `cubic-bezier(0.2, 1.4, 0.4, 1)` | scale 2.2→0.95→1 |
| Soft pulse | `1.6s` | `ease-in-out` | opacity 1→0.4→1, infinite |

All animations respect `prefers-reduced-motion: reduce` — disable or use `animation: none`.

## Component rules

### Buttons (`.btn`)
- Gradient-lit surface: `linear-gradient(rgb(255 255 255 / 0.05), rgb(0 0 0 / 0.12)), var(--surface)`
- Border: `1px solid var(--surface-3)`
- Radius: `var(--radius)` (16px)
- Press state: `transform: scale(0.97)` + inset shadow
- `.primary`: accent gradient + `--accent-deep` border + pink glow
- `.ghost`: transparent background, no border/shadow

### Cards
- Width: `min(100%, 22rem)` or full grid
- Background: `linear-gradient(180deg, var(--surface-2), var(--surface))`
- Border: `1px solid rgb(244 242 255 / 0.09)`
- Shadow: `var(--shadow)`
- Radius: `var(--radius)`

### Game cards (hub)
- Icon box: `3rem × 3rem`, radius 14px, accent-colored bg `rgb(255 77 109 / 0.12)`
- CTA pill: `--accent-2` bg, dark text, radius 999px
- Hover: translateY -2px, cyan border glow

### Chips & badges
- Background: `rgb(0 0 0 / 0.3)`
- Border: `1px solid var(--surface-2)` or dashed for special
- Radius: `999px`
- Selected state: `--accent-2` border + cyan tint bg

### Form fields
- Background: `rgb(0 0 0 / 0.28)`
- Border: `1px solid var(--surface-2)`
- Focus: `border-color: var(--accent-2)`
- Inset shadow for depth

### Topbar
- Fixed top, sticky on hub
- Background: `rgb(13 11 30 / 0.72)` with `backdrop-filter: blur(12px)`
- Ghost back button, never floating naked arrows

### Icons
- Lucide SVG only, NO emoji anywhere
- `.ic`: 1.25em
- `.ic-inline`: 1.1em, vertical-align -0.18em
- Accent icons use `--accent-2`

## Accessibility

- Contrast targets: WCAG AA for text on all surfaces
- Focus visible: `outline: 2px solid var(--accent-2); outline-offset: 2px`
- Reduced motion: all animations disabled via media query
- Semantic landmarks and labels

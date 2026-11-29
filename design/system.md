# Impostor PWA — Design System

Source of truth: `src/style.css` (tokens, background depth, buttons, cards, chips).

## Colors

| Token | Value | Usage |
| --- | --- | --- |
| `--bg` | `#0d0b1e` | App background (deep indigo-black) |
| `--surface` | `#16122e` | Cards, buttons base |
| `--surface-2` | `#1f1a45` | Cards borders, raised surfaces |
| `--surface-3` | `#2a2358` | Hover borders, strong borders |
| `--accent` | `#ff4d6d` | Primary action (pink/red) |
| `--accent-deep` | `#c9184a` | Primary border/deep gradient stop |
| `--accent-2` | `#4dc9ff` | Secondary accent (cyan): icons, counts, focus |
| `--gold` | `#f7c948` | Host crown |
| `--win` | `#4ade80` | Success (copied check, win verdict) |
| `--text` | `#f4f2ff` | Primary text |
| `--text-dim` | `#9b94c0` | Hints, labels, dim icons |

Source: `src/style.css` `:root`.

## Background depth

Body paints three fixed layers: pink radial glow top-center (`rgb(255 77 109 / 0.13)`), cyan radial glow bottom-right (`rgb(77 201 255 / 0.07)`), and a bottom-up black vignette. Never present screens as flat color washes.

## Typography

Font stack: `system-ui, -apple-system, sans-serif`. Scale seen in components: display/logo ~2.5rem 900, screen titles ~1.9rem 800, room code monospaced letters spaced, body 1rem, hints 0.85–0.9rem dim.

## Spacing & radius

Screens: centered column, `gap 1rem`, padding `4.2rem 1.5rem 2rem` (topbar clearance). Cards: radius `--radius` (16px), padding `0.9rem 1rem`.

## Shadows

| Token | Value |
| --- | --- |
| `--shadow` | `0 10px 34px rgb(0 0 0 / 0.5)` |

Buttons additionally use "table depth": bottom black lip (`0 2px 0 rgb(0 0 0 / 0.35)`) + top inset light; primary adds pink glow `0 4px 16px rgb(255 77 109 / 0.35)`.

## Component rules

- **Buttons (`.btn`)**: gradient-lit surface, border `--surface-3`, radius 16, press = scale(.97) + inset shadow. `.primary` = accent gradient + deep border + pink glow. `.ghost` = transparent (topbars, back links).
- **Cards (`.players-card`, `.cfg-row`)**: `min(100%, 22rem)` wide, gradient+surface bg, 1px `--surface-2` border, `--shadow`, radius. Grouped rows: icon slot left (accent-2, 1.5em), content right, `flex-wrap` so hints never crush the row.
- **Topbar**: fixed top, ghost "Salir/Volver" button centered; never a floating naked back arrow.
- **Icons**: lucide SVG only, NO emoji anywhere in the UI. `.ic` 1.25em, `.ic-inline` 1.1em inline-with-text.
- **Chips**: `waiting-chip`, `player-count-badge` — dark pill (`rgb(0 0 0 / 0.3)`), 1px `--surface-2` border, dim text, icon leading.
- **Contrast targets**: AA for text on all surfaces; interactive focus always visible (`outline 2px accent-2`).

## Motion

Screen-in entrance (translateY 8px→0, 0.25s), row-in stagger, countdown pulse/explode, hover lift on buttons/cards; all under `prefers-reduced-motion` respect where applicable.

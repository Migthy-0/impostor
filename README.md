# Migthy Games

Family game hub built with Astro: a landing page with a menu that links to the
games, and one route per game. The first game is **Impostor**: crewmates share a
secret word, impostors get nothing. Find the impostor.

Routes: `/` (hub), `/salas/` (global open-rooms cartelera), `/impostor/`, `/subasta/` and `/basta/`.

## Stack

- Astro (static site) with its **ClientRouter** (`astro:transitions`): the first
  load is a normal page load, and navigations between the hub and the games swap
  `<body>` in place without reloading the document.
- **Tailwind CSS 4** (`@tailwindcss/vite`) + **tailwind-animations** for the hub
  (`src/styles/tailwind.css` + `src/styles/global.css`).
- Games stay vanilla JS (no framework; keeps the bundle tiny for a party game),
  mounted into `#app` by their boot module.
- Supabase: Postgres + Realtime (lobby presence/state) + Edge Function for the
  server-side deal (a client can never read another player's word — RLS)
- PWA via `vite-plugin-pwa` (`@vite-pwa/astro`)

### Tailwind preflight is hub-only

`src/styles/tailwind.css` is imported **only** by `src/layouts/Layout.astro`
(the hub). Tailwind's preflight reset would restyle the unmigrated game pages,
so it must never be imported from `GameLayout.astro` or a game page. Impostor
and Subasta keep `src/shared/styles/game-shell.css` (the old `src/style.css`);
Basta layers `src/games/basta/basta.css` on top of the same shared tokens. A
game moves to Tailwind only when that game itself is migrated, one at a time,
and only then drops its `game-shell.css` dependency.

## Setup

1. Create a Supabase project, then:

   ```sh
   cp .env.example .env   # fill VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
   ```

   > Note: the harness blocks creating `.env*` files; create yours manually
   > with the values from Project Settings → API. Enable anonymous sign-ins
   > in Auth settings.

2. Apply the schema: `supabase/migrations/0001_init.sql` (SQL editor or CLI).
3. Deploy the deal function:

   ```sh
   supabase functions deploy start-round
   ```

4. Run:

   ```sh
   pnpm install
   pnpm dev
   ```

## Flow

hub (`/`) → choose a game, or open the **Salas** tab in the hub header
(`/salas/`). The Salas tab is the global cartelera: every live public room of
every game mixed together, with Todas / Impostor / Subasta / Basta filters, the
«Toca para entrar» label, loading skeleton, empty state and error with «Reintentar».
Each game home (`/impostor/`, `/subasta/`, `/basta/`) keeps its own **Crear sala** button
and lists only that game's open rooms (no cross-game chips), plus a small
«Ver todas las salas» link to `/salas/` (10 s poll via
`src/shared/rooms-list.js`). Tapping an open room opens the confirmation sheet
and goes to the name/avatar step in join mode with that room preselected (name
taken → rename in place → `join_room` RPC). When this device already has a saved
name, «Crear sala» and «Entrar» skip the «Ponle un nombre» screen and go straight
to the lobby or join; from `/salas/` the ticket carries
the room to its own game page (`/<game>/?sala=CODE`) so the same join flow runs
there. Locked rooms («Jugando» / «Llena») stay visible as `aria-disabled`
tickets with their textual reason. Rooms are public — the ticket list is the
only way in and the UI never shows an access code (the internal room id stays
the database key; `join.js` keeps its join logic). Creating a room goes name →
lobby (realtime) → host config → countdown 3-0 → card reveal (own card only) →
IRL discussion/vote → host taps «Revelar impostor» → result (impostor + word).
In the waiting lobby, tapping your own player card turns its name into an inline
edit (max 16 characters, unique in the room, Enter confirms / Escape cancels)
while the room stays in lobby; nobody else's card has the affordance and it
disappears once the round starts.

Basta and Subasta now have game-specific sticker identities in the waiting
lobby — Basta a notebook + letter die, Subasta a numbered paddle + sealed
lot — and the generic light cone (home beam) is disabled across their
screens (rooms, join, lobby, config, play and result) while Impostor's is
unchanged. Basta also hides the visual scrollbar on its vertically
scrolling stages without disabling scrolling.

Each game's own rooms home (`/impostor/`, `/subasta/`, `/basta/`) no longer
shows the «Salas de …» poster heading — the «Noche de juegos» kicker and
«Toca una sala para entrar.» subtitle stay, with the game name in the
topbar — while the global `/salas/` hub keeps its «¿A qué jugamos?» heading.
On the home cartelera, Basta paints a ghost cyan ruled-notebook wallpaper
(category names plus A/Ñ/B letters) and Subasta a gold perforated
lot-ticket roll (LOTE stubs and `$` seals); Impostor keeps its Mansión Clue
background and the global hub mounts no wallpaper.

The **Impostor** host config (`src/games/impostor/screens/config.js`, artboard
`03-config-impostor.html`) is one word-prompt ticket — «¿De qué quieres las
palabras?» — with an inline Fácil/Medio/Difícil difficulty and an
impostor-count lever. «Iniciar partida» validates the real rules before
dealing: at least 3 players, impostors under half the table, and a non-empty
prompt. Voting happens in real life: the host taps «Revelar impostor» and
every phone shows the impostor(s) and the secret word.

**Subasta** (`/subasta/`) follows the same entry flow, then its own host config
(`src/games/subasta/screens/subasta-config.js`, artboard
`04-subasta-config.html`): a theme ticket («Escribe un tema» with example
chips), the `$20` / 4-slot rules reminder, and a «Generar catálogo» step that
shows only the lot count (the items stay sealed) before «Entrar a la subasta».
In the auction (`05-subasta-en-juego.html`), **Registro D** runs the table:
each player has `$20` and 4 slots, the lot ticket carries the theme and a live
price, one tap on the winner row saves that lot and advances, and a «Últimos
lotes» sheet lets the host correct or remove any registration while the
auction runs; the last player with free slots auto-receives the remaining lots
at `$0`.

**Basta** (`/basta/`) is an online room game like Impostor and Subasta, and
the hub menu offers Basta, Impostor and Subasta. Creating or joining a Basta
room goes name → lobby (realtime) → host setup: the host picks the mode
(«Basta clásico» or «Mixed», internal keys `trad` / `revoltijo`), sees the
shared category sample for the whole room, and presses «Lanzar dado», which
calls `basta_roll` (migrations `0030_basta_roll.sql` and
`0031_basta_round.sql`). The roll keeps the room in `lobby` and merges the
letter and timestamp into `config`; the host can re-roll and then press
«Iniciar partida» (`basta_start`), which flips the room to `playing`. Every
client lands on the letter screen, then fills their own answer sheet and
presses «Terminé» once every category is filled (still editable afterwards),
and when every player marked finished the room flips to `result` and shows the
points table. The scoring rule: an answer counts only when it is filled and
starts with the round letter (accent/case-insensitive); shared normalized
answers give 25 points each, unique valid answers give 50, and only the per-player
totals are summed. Basta has no AI: its 612-category pool is hand-written in
`src/games/basta/categories.js`. The old local single-device flow is no longer
mounted on `/basta/`. In dev, `?demo=rooms` fills the list with fake
lobby/playing/full rooms without hitting Supabase.

## Testing

Safe verification never touches a real Supabase: it creates no rooms, players
or rows. The deterministic checks are:

```sh
pnpm test     # node --test tests/ — pure rules + DOM harnesses, no network/Supabase
pnpm build    # Astro build (5 routes) — catches broken imports/JSX
```

For a manual UI pass, run `pnpm dev` and open the demo cartelera — it is
gated behind `import.meta.env.DEV` and never reaches Supabase:

- `http://localhost:4321/impostor/?demo=rooms` — fake open/playing/full rooms.
- `http://localhost:4321/salas/?demo=rooms` — global cartelera with every game.
- `http://localhost:4321/impostor/?demo=rooms&lobby=blocked|ready|waiting|closed` — lobby states.

The browser `e2e/` specs are safe too: they run against a local `pnpm dev`
server and the in-memory `e2e/support/fake-supabase.mjs` backend, so Supabase
calls are mocked, no request leaves the machine, and no real rooms or players
are created or deleted (see `e2e/README.md`). `mobile.spec.mjs` uses local demo
data. They still need Playwright and a running dev server; run them explicitly
with the commands in `e2e/README.md`.

## Basta (online rooms)

Basta at `/basta/` uses the shared room flow (rooms, lobby, `/salas` cartelera)
and has two modes, picked by the host in the Basta setup screen (artboard
`design/basta-modos/02-selector-segmentado.html`):

- **Basta clásico** (key `trad`) — the six fixed categories in order: Nombre,
  Apellido, Lugar, Flor o fruto, Animal and Cosa (the first six of the pool in
  `src/games/basta/categories.js`).
- **Mixed** (key `revoltijo`) — 10 random categories from the 612-entry pool.
  The 10-category sample is shared per room in `rooms.config.basta_categories`,
  visible in the host setup before starting, and the host-only «Otra muestra»
  redraws and saves it. The sample shown is exactly the round played. Changing
  mode merges `basta_mode` plus the matching category keys (6 classic or 10
  mixed) into the fresh room config, never replacing other config keys.

The host's primary action «Lanzar dado» calls `basta_roll`, a security-definer
RPC that only the host of a lobby room can run. It draws one letter uniformly
from the 27-letter Spanish alphabet (`A`–`Z` plus `Ñ`) and merges
`basta_letter` and `basta_rolled_at` into `rooms.config` while the room stays
in `lobby`. As soon as a letter exists every client lands on the Basta letter
screen (the first roll animates; an older letter on reload shows settled, and
reduced motion stays static). The draw opens with a short pre-roll beat (a calm
shake before the letter cycles) so a guest arriving right after the host's roll
still catches the draw from its beginning, and while a Basta room waits in the
lobby its read-only poll runs every ~2 s instead of 8 s so a late realtime push
never leaves a guest in the lobby while the host already rolled. The host can
«Tirar de nuevo» (`basta_roll` again, as many times as needed) or «Iniciar
partida» (`basta_start`), which requires a lobby room, a rolled single letter and
valid shared categories, then sets `state = 'playing'` and `started_at`;
non-hosts wait calmly.

During `playing`, `basta-play` is each player's own answer sheet: the round
letter, the mode, one input per category of `basta_categories` (labels from
`categories.js`, 60-character max), a calm live hint when an answer does not
start with the letter, and a local draft keyed by room + player so a reload
restores what this phone typed. Answers save through `basta_answer` debounced
(~700 ms) and on blur; «Terminé» becomes available once every category has
non-empty text and marks the player finished while inputs stay editable (later
edits save with `p_finished = false`; the server keeps the finished mark). A
calm progress line from `basta_progress` shows how many players finished
(realtime + poll). When every player finished, `basta_answer` flips the room to
`result` in the same call and clients route to `basta-result`: the points table
from `basta_scores` fits phones without horizontal scroll — categories are rows,
players are columns with each answer caption and its points, and a totals row
closes the table. Scoring requires a filled answer that starts with the round
letter (accent/case-insensitive): shared normalized answers score 25 each,
unique valid answers score 50, and invalid/empty answers score 0; only the
player totals are summed. On the result screen the room creator has «Jugar otra
ronda» (`basta_next_round`), which resets the room to the waiting lobby with the
same players, clears answers, «Terminé» marks and the letter, and keeps the
chosen mode; guests see «Esperando…» and are routed to the lobby automatically
when the room resets. Basta has no AI: the 612-category pool is hand-written
in `src/games/basta/categories.js`.

Routing (`src/shared/screens/lobby.js` `routeFromRoom` and
`src/games/basta/boot.js` resume): Basta lobby without a letter → lobby; lobby
with a letter → `basta-game`; `playing` → `basta-play`; `result` →
`basta-result`. Impostor and Subasta keep their own routes.

`/basta/` is no longer a local single-device slice. The old local modules stay
in the repository untouched: `screen.js` (mode screen + paper-sheet round) and
its `tests/basta-screen.test.mjs` are no longer mounted by the page;
`modes.js`, `categories.js` and `basta.js` remain and are reused by the online
screens.

- `src/pages/basta.astro` — `/basta/` online page shell (imports `rooms.css`, `basta.css` and the boot).
- `src/games/basta/boot.js` — boot guard; registers shared screens and the Basta screens, consumes `?sala=CODE`, resumes the room on reload and boots once per `#app[data-game="basta"]` on `astro:page-load`.
- `src/games/basta/screens/` — online Basta screens (`basta-config` host setup + shared sample + letter die, `basta-game` rolled-letter view, `basta-play` answer sheet, `basta-result` points table).
- `src/games/basta/categories.js` — hand-written 612-entry category pool and `drawCategories` (no AI).
- `src/games/basta/modes.js` — pure mode config (Basta clásico / Mixed), sample draw (`drawSample`) and safe `basta-mode` persistence.
- `src/games/basta/basta.js` — pure round rules (classic categories, letter pick, validation, banner countdown).
- `src/games/basta/basta.css` — Basta styles imported by the page (shared tokens/components come from `src/shared/styles/game-shell.css`).
- `src/games/basta/screen.js` — legacy local single-device screen, kept in the repo but no longer mounted.
- `tests/basta.test.mjs` — unit tests for the pure round rules.
- `tests/basta-categories.test.mjs` — category pool and draw tests.
- `tests/basta-modes.test.mjs` — mode config, sample draw and persistence tests.
- `tests/basta-screen.test.mjs` — mounted local mode-screen and round tests (fake DOM).
- `tests/basta-online.test.mjs` — mounted online Basta config/letter screen tests.
- `tests/basta-partida-client.test.mjs` — mounted online Basta answer sheet/result tests.

## Layout

- `src/pages/` — Astro routes: `index.astro` (`/`), `salas.astro` (`/salas/`), `impostor.astro` (`/impostor/`), `subasta.astro` (`/subasta/`) and `basta.astro` (`/basta/`).
- `src/layouts/Layout.astro` — hub shell: imports `src/styles/tailwind.css` + `src/styles/global.css`, renders the header with the Salas tab (`aria-current` on `/salas/`), `<ClientRouter />`, and boots the hub widgets (music, version badge, install prompt) on first load and on `astro:page-load`.
- `src/layouts/GameLayout.astro` — game shell: imports `src/shared/styles/game-shell.css`, renders `<ClientRouter />` and the empty `<div id="app" data-game="…">` that each game mounts into. Impostor, Subasta and Basta pages also import `src/shared/styles/rooms.css`.
- `src/shared/` — shared game infrastructure: `ui.js` (screen registry, `go()`, `el()`), `state.js`, `supabase.js`, `lifecycle.js`, `rooms-list.js` (pure open-rooms mapping/query), room-flow screens (`screens/`), components (`components/room-ticket.js`, `room-sheet.js`) and styles.
- `src/games/<game>/` — one folder per game:
  - `src/games/impostor/` — Impostor (`main.js` boot + `screens/`, word packs, wiki/description helpers).
  - `src/games/subasta/` — Subasta (`boot.js` + `screens/` and `components/`).
  - `src/games/basta/` — Basta (`boot.js`, `screens/`, `screen.js`, `basta.js`, `modes.js`, `categories.js`, `basta.css`).
- `src/styles/tailwind.css` — Tailwind 4 entry and `@theme` tokens (hub-only); `src/styles/global.css` — hub component styles Tailwind utilities do not express; `src/shared/styles/game-shell.css` — shared game tokens/components.
- `src/shared/lifecycle.js` — ClientRouter lifecycle owner: `pageInterval`/`pageTimeout` track timers, `onPageLeave` registers cleanup, and `runPageLeave()` (wired to `astro:before-swap`) clears those timers, drops every realtime channel (`removeAllChannels`) and runs the leave callbacks.

### Why game bootstraps run on `astro:page-load`

ClientRouter swaps `<body>` without re-running the page's module scripts, and
module state survives navigations. A game that only mounted at module top level
would leave the new, empty `#app` blank when the player returns to it from
another route, while timers and realtime channels from the page being left would
keep running. Every game therefore has a small boot module
(`src/games/<game>/boot.js`, or `main.js` for Impostor) that:

1. registers `document.addEventListener('astro:page-load', () => start())` so
   it runs on the initial load and on every ClientRouter arrival;
2. looks up `#app[data-game="<game>"]` and returns early when it is missing or
   is the same root already started (`startedRoot`), so the boot runs **once per
   root**;
3. relies on `src/shared/lifecycle.js` (`astro:before-swap`) for timers,
   callbacks and realtime channel teardown when leaving the page.

### Copy conventions

All user-facing copy is Spanish, warm and calm (never raw errors), and the word
«host» is never user-visible anywhere in the app — the role copy says «Creador»
(or «quien creó la sala» / «Esperando…»), and server messages that mention host
are mapped to friendly Spanish before reaching the UI. Internal identifiers,
RPC names and test hooks may still contain host; `tests/copy-rule.test.mjs`
guards the rendered copy.

## Adding a new game (5 steps)

1. Create `src/games/<game>/` with the game logic and screens, plus a `boot.js`
   that mounts into `#app[data-game="<game>"]` on `astro:page-load` and guards
   with `startedRoot` so it boots once per root (copy the shape of
   `src/games/basta/boot.js`).
2. Add the route `src/pages/<game>.astro` using `GameLayout.astro` with
   `game="<game>"`, importing the game's CSS and its boot module in a
   `<script>`; add the game name to the `Props['game']` union in
   `GameLayout.astro`.
3. For Supabase rooms, use `freshChannel`/`removeAllChannels` from
   `src/shared/supabase.js` and `pageInterval`/`pageTimeout`/`onPageLeave` from
   `src/shared/lifecycle.js`; register screens with `registerScreen` and
   navigate via `go()`/`navigateTo()` so nothing survives a ClientRouter swap.
4. Add a card linking to `/<game>/` in `src/pages/index.astro`.
5. Add deterministic tests under `tests/` (pure rules plus boot/sync behavior),
   run `pnpm test` and `pnpm build`, and update this README and
   `design/system.md`.

## Deploy

Production runs on Vercel. <https://play.migthy.dev> is the only custom domain
for this games app. `vercel.json` declares no host redirects, so
`play.migthy.dev`, the `.vercel.app` aliases, Vercel preview deployment URLs and
localhost are all served directly.

`migthy.dev` and `www.migthy.dev` belong to Ale's portfolio, not to this games
project: they are not served or redirected by this repository. They must stay
unattached here; if either host is still attached to this Vercel project,
detach it in the Vercel project settings → Domains.

The production deployment is also reachable through its Vercel aliases:
<https://gaming-migthy.vercel.app>, <https://migthy-gaming.vercel.app> and
<https://migthy-playground.vercel.app>.

```bash
./scripts/deploy.sh    # pull env, build locally, deploy prebuilt to production
```

The bundle needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` at build time;
they are stored as Vercel environment variables and `vercel pull` supplies them,
so no `.env` file is committed. `dist/` is generated, never committed.

### Version

The discreet footer version (`v2.18.2` on the hub and every game screen) is
read at build time from `package.json` (`"version"`): that file is the single
source of truth, so there is nothing else to edit. The number changes only when
asked; there is no automatic bump. To release a new version:

```bash
npm version minor --no-git-tag-version   # or patch / major
```

That rewrites `package.json`; the next build bakes the new number into the
badge. Commit the `package.json` change with the rest of the release.

### Franchise word packs

`scripts/sync-character-packs.mjs` refreshes the Disney, Pixar, Dragon Ball
and SpongeBob packs from public APIs and writes
both `src/games/impostor/wordpacks.characters.js` and the edge function's
`supabase/functions/start-round/characters.ts` from the same run. The generated
files are committed, so a round never calls a third-party API: a dead upstream
cannot break a game. Re-run it and commit when packs should be refreshed:

```bash
node scripts/sync-character-packs.mjs
```

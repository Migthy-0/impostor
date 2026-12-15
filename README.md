# Migthy Games

Family game hub built with Astro: a landing page with a menu that links to the
games. The first game is **Impostor**: crewmates share a secret word, impostors
get nothing. Find the impostor.

## Stack

- Astro (static site) for the hub shell; the game itself stays vanilla JS
  (no framework, keeps the bundle tiny for a party game)
- Supabase: Postgres + Realtime (lobby presence/state) + Edge Function for the
  server-side deal (a client can never read another player's word — RLS)
- PWA via `vite-plugin-pwa`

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

hub (`/`) → choose a game → **Impostor** (`/impostor/`): home (Host/Join) →
name → lobby (realtime) → host config → countdown 3-0 → card reveal (own card
only) → vote → result.

## Basta (local)

Local single-device slice of classic Basta at `/basta/`: a round letter is
picked from the Spanish alphabet (minus the hard initials K, W, X, Y, Ñ, Q and
Z) and the answer sheet asks for the six classic categories in order — Nombre,
Apellido, Lugar, Flor o fruto, Animal and Cosa. Answers validate live (trimmed,
case- and accent-insensitive: «Álvaro» starts with A) with a warning on a wrong
first letter; BASTA stays disabled until all six are filled and start with the
round letter. Pressing it shows «Ronda terminada» with the six answers and an
«Otra ronda» button that picks a new letter. Multiplayer and scoring are out of
scope: the other players are static UI state, and `?demo=1` shows the 10 s
«¡Alguien gritó BASTA! Te quedan 10 s» banner.

- `src/pages/basta.astro` — `/basta/` page shell (no Supabase).
- `src/games/basta/screen.js` — vanilla JS screen mounted into `#app`.
- `src/games/basta/basta.js` — pure round logic (categories, letter pick, validation, banner countdown).
- `src/games/basta/basta.css` — answer-sheet styles imported by the page (shared tokens/components come from `src/shared/styles/game-shell.css`).
- `tests/basta.test.mjs` — unit tests for the pure rules.

## Layout

- `src/pages/` — Astro routes: `index.astro` (hub), `impostor.astro` (`/impostor/`), `subasta.astro` (`/subasta/`) and `basta.astro` (`/basta/`).
- `src/layouts/Layout.astro` — hub shell (header + global styles).
- `src/shared/` — shared game infrastructure (`ui.js`, `state.js`, `supabase.js`, room-flow screens, components and `styles/game-shell.css`).
- `src/games/impostor/` — Impostor game source (vanilla JS, unchanged); `main.js` is the
  game entry, mounted by `impostor.astro`.
- `src/games/subasta/` — Subasta screens and components.
- `src/games/basta/` — Basta logic, screen and styles.
- `src/styles/global.css` — hub styles; `src/shared/styles/game-shell.css` — shared game styles.

## Deploy

Production runs on Vercel at <https://gaming-migthy.vercel.app>
(alias of the production deployment; also `migthy-gaming` and `migthy-playground`).

```bash
./scripts/deploy.sh    # pull env, build locally, deploy prebuilt to production
```

The bundle needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` at build time;
they are stored as Vercel environment variables and `vercel pull` supplies them,
so no `.env` file is committed. `dist/` is generated, never committed.

### Version

The discreet footer version (`v2.2.0` on the hub and every game screen) is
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

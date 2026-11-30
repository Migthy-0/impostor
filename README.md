# Impostor PWA

Multiplayer party game: crewmates share a secret word, impostors get nothing.
Find the impostor.

## Stack

- Vite + vanilla JS (no framework, keeps the bundle tiny for a party game)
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

home (Host/Join) → name → lobby (realtime) → host config → countdown 3-0 →
card reveal (own card only) → vote → result.

## Deploy

Production runs on Vercel at <https://impostor-migthy-devs-projects.vercel.app>.

```bash
./scripts/deploy.sh    # pull env, build locally, deploy prebuilt to production
```

The bundle needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` at build time;
they are stored as Vercel environment variables and `vercel pull` supplies them,
so no `.env` file is committed. `dist/` is generated, never committed.

### Franchise word packs

`scripts/sync-character-packs.mjs` refreshes the Disney, Pixar, Dragon Ball,
SpongeBob, Ghibli, Rick and Morty and Pokemon packs from public APIs and writes
both `src/wordpacks.characters.js` and the edge function's
`supabase/functions/start-round/characters.ts` from the same run. The generated
files are committed, so a round never calls a third-party API: a dead upstream
cannot break a game. Re-run it and commit when packs should be refreshed:

```bash
node scripts/sync-character-packs.mjs
```

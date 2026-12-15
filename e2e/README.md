# e2e browser tests

Two kinds of Playwright specs live here:

- **Safe, mocked** (run locally against `pnpm dev`): `duplicate-name.spec.mjs`
  and `mobile.spec.mjs`. They use `e2e/support/fake-supabase.mjs`, which fakes
  auth, PostgREST (`rooms`/`players`/`join_room`) and the Phoenix realtime
  channel in-process, and denies every other external HTTP/WebSocket request by
  default. No request leaves the machine; `mobile.spec.mjs` also points at
  `?demo=rooms` (local sample data, no Supabase at all).

- **Unsafe legacy suites** (must NOT be run against the mock, and must NOT be
  run in this verification because they hit a live Supabase project): the
  full-game flows that still exercise real Postgres + Realtime + the
  `start-round` edge function + the AI catalog:

  - `game.spec.mjs` — full 4-phone Impostor round against a deployed app.
  - `two-impostors.spec.mjs` — 5-phone two-impostor round.
  - `subasta-end-room.spec.mjs` — Subasta end-room flow; it PATCHes and reads
    real room rows with captured Supabase credentials.

  These three are intentionally left as live-integration suites. They also
  still describe the old code-entry navigation (`Comparte este código`,
  `CÓDIGO`) and must be migrated to the cartelera ticket flow and to the mock
  backend before they can be part of a safe local run.

Run the safe specs with:

```sh
pnpm dev --port 4321 &   # or your local dev server
npx playwright test e2e/duplicate-name.spec.mjs e2e/mobile.spec.mjs
```

`playwright.config.mjs` runs serially (`workers: 1`) because the fake backend is
shared in-process across the browser contexts of a single spec.

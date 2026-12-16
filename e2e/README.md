# e2e browser tests

All browser specs here are safe and mocked: they run locally against `pnpm dev`
and no request leaves the machine. `e2e/support/fake-supabase.mjs` provides an
in-memory Supabase backend that fakes auth, PostgREST (`rooms`, `players`,
`hands`, `subasta_registrations`, `auction_scores`), the RPCs
(`join_room`, `subasta_scores`), the Impostor edge functions
(`start-round`, `round-action`) and the Phoenix realtime channel.
Every other external HTTP request and WebSocket is denied by default and any
leak fails the spec's `blocked` assertion. `mobile.spec.mjs` also points at
`?demo=rooms` (local sample data, no Supabase at all).

- `game.spec.mjs` — full four-phone Impostor round: cartelera ticket joins,
  locked ticket for a late player, card reveal, IRL voting, one-tap host
  reveal and the result screen with the impostor and secret word.
- `two-impostors.spec.mjs` — five-phone two-impostor round with companion
  names and one host reveal showing both impostors and the secret word.
- `subasta-end-room.spec.mjs` — Subasta end-room flow: the test writes a tiny
  catalog through the fake PostgREST (no AI call), plays the host-only one-tap
  Registro D flow with host controls and a read-only guest phone, verifies the
  synchronized 3-2-1 countdown revealing every table at once and «Volver a la
  sala» reopening the same lobby while the guest waits; it also checks the
  room row and cleanup.
- `duplicate-name.spec.mjs` — a taken name is refused on the name screen and
  the player picks another one in place.
- `mobile.spec.mjs` — phone layout, safe areas and UI checks (mostly demo data).
- `rooms-realtime.spec.mjs` — a room created on one phone appears in (and disappears from) another phone's open-rooms list through realtime, without waiting for the 30 s fallback poll.

Run the whole safe suite with:

```sh
pnpm dev --port 4321 &   # or your local dev server
npx playwright test e2e/duplicate-name.spec.mjs e2e/mobile.spec.mjs e2e/game.spec.mjs e2e/two-impostors.spec.mjs e2e/subasta-end-room.spec.mjs e2e/rooms-realtime.spec.mjs
```

`playwright.config.mjs` runs serially (`workers: 1`) because the fake backend is
shared in-process across the browser contexts of a single spec.

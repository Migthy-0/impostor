# Basta online: salas, modo y dado de letras

Turn Basta from a local single-device slice into an online room game like Impostor and Subasta: create/join rooms, host picks the Basta mode, host rolls one letter die shared with the room. No scoring and no round sheet yet.

## Specs

- **S1** — Ale's request (verbatim): «Okay amor, entonces vamos a hacerlo funcional, crea las salas igual que con los otros juegos.»
- **S2** — Ale's request (verbatim): «El se selecciona el modo de juego de basta, se lanza un dado (el host) es UN dado con todas las letras del alfabeto, la letra que salga aleatoriamente es la que se tiene que seguir para basta, este flujo es para ambos modos de juego de basta.»
- **S3** — Ale's request (verbatim): «De momento hasta ahí amor. Sin puntajes todavía pero las abra más adelante»
- **S4** — Contract (parent's design decisions, binding for both writers):
  - Game key `basta`; room rows keep the existing shape: `rooms.id` (4-letter code), `host_id`, `state` (`lobby` | `playing`), `config` jsonb (`{ game: 'basta', basta_mode: 'trad' | 'revoltijo', basta_letter: 'A'..'Z' | 'Ñ', basta_rolled_at: iso }`), `is_public: true`. `players` and `join_room` / `rename_player` unchanged.
  - `MAX_PLAYERS` stays 10; `/salas` lists Basta rooms like the other games (chips: Todas / Impostor / Subasta / Basta).
  - New migration `supabase/migrations/0030_basta_roll.sql` with `basta_roll(p_code text) returns text`, `language plpgsql security definer set search_path = public`:
    - `app_proto_ok()` gate raising with errcode `42501` (same message style as `join_room`);
    - room must exist; caller must be the host (`rooms.host_id = auth.uid()`), otherwise a Spanish error; room must be in `lobby`, otherwise a Spanish error;
    - picks one letter uniformly at random from the Spanish alphabet `ABCDEFGHIJKLMNÑOPQRSTUVWXYZ` (27 upper-case letters, Ñ included);
    - merges into `rooms.config` (never replaces it wholesale: keep `game`, `basta_mode`, and anything else already there), sets `basta_letter`, `basta_rolled_at = now()`, and flips the room to `state = 'playing'`, `started_at = now()`;
    - returns the chosen letter; `grant execute on function basta_roll(text) to authenticated;`
    - commented in the existing migration style and accepted by the migration-order test (`tests/voting-cleanup-migration.test.mjs` re-parses every migration in filename order).
  - Host flow: create/join Basta room like the other games → waiting lobby → host opens the Basta setup screen, picks the mode (Basta tradicional / Revoltijo, reusing `src/games/basta/modes.js`), and presses the single primary action «Lanzar dado» which calls `basta_roll`. The room then flips to `playing` and every client lands on the Basta letter screen showing the rolled letter big (a die / letter reveal), the chosen mode, and a calm «La letra es… / esperando la ronda» state. No answer sheet, no timer, no scoring yet (S3).
  - The existing local single-device flow stops being mounted on `/basta/`; `src/pages/basta.astro` becomes the online page shell like `subasta.astro` (imports `rooms.css` too). Pure modules (`modes.js`, `categories.js`, `basta.js`) stay and are reused; `screen.js` and its tests stay in the repo untouched.
  - The Basta hub card comes back (restore comment in `src/pages/index.astro` was left in commit 5613f2e) and Basta appears in the open-rooms chips/tickets; tests and README follow.
  - Version bump to `2.13.0` → `2.14.0` (minor feature).
- **S6** — Ale's request (verbatim): «Oki amor. Una cosita extra si cae una letra que la familia no quiere se da la opción de tirar de nuevo o iniciar. Por ejemplo sale la ñ nadie la quiere se da opción a otra tirada o las n veces que sean, y cuando ya irl se decida esa letra el host puede iniciar la partida». Replaces the single-shot roll in S4:
  - `basta_roll(p_code)` keeps the room in `lobby` (it no longer flips the state) and merges `basta_letter` + `basta_rolled_at`; it may be called again any number of times while the room is in lobby, host only, uniform over the 27-letter Spanish alphabet.
  - New `basta_start(p_code text)` security-definer RPC: `app_proto_ok()` gate, room exists, host only, room in `lobby`, requires `rooms.config.basta_letter` to be a non-empty single letter (otherwise a Spanish error); sets `state = 'playing'` and `started_at = now()`; `grant execute ... to authenticated`.
  - Client: as soon as the room has a rolled letter (`config.basta_letter`), every client lands on `basta-game` (still in lobby): the letter is shown big to everyone; the host sees «Tirar de nuevo» (calls `basta_roll` again) and «Iniciar partida» (calls `basta_start`); non-hosts see a calm waiting state. Once the room is `playing` the host buttons disappear and the letter stays as the round letter. Host setup (`basta-config`) keeps the mode picker + «Lanzar dado» (calls `basta_roll`) and then goes to `basta-game`. Lobby routing: lobby without letter → lobby; lobby with letter → `basta-game`; `playing` → `basta-game`. All new RPCs are added to `e2e/support/fake-supabase.mjs`.
- **S7** — Ale's request (verbatim): «te pido una animación de elección de letra que haga que se vea claridad en la elección». The letter reveal on `basta-game` must make the draw feel clear: when a letter is rolled (or re-rolled, i.e. `basta_rolled_at` changes), the die visibly spins through letters fast and slows down, then lands on the rolled letter with a clear reveal (pop/highlight) so everyone sees unambiguously which letter was chosen; the final letter and the mode stay readable and stable after the animation. Late joiners / reloads with an already-rolled letter show it settled (no long re-spin). `prefers-reduced-motion: reduce` shows the final letter immediately with no motion. Animation lives in `src/games/basta/screens/game.js` + `src/games/basta/basta.css` with design/system.md tokens.
- **S5** — Risk (both units): `Risk: item 2` (new security-definer RPC with host-only guard) and `Risk: item 3` (shared `home.js` / `name.js` / `lobby.js` / `rooms-list.js` dispatch used by Impostor and Subasta). Never break Impostor or Subasta flows; keep the current room state values; always merge `rooms.config` instead of replacing it.

## Tasks

- T1 (S1, S2, S4, S5, S6) — Online plumbing: migration `0030_basta_roll.sql` (`basta_roll` re-rollable, lobby-preserving; `basta_start` host-only flips to playing), `e2e/support/fake-supabase.mjs` (both fakes), `src/games/basta/boot.js` + `src/pages/basta.astro` online, `src/pages/index.astro` Basta card restored, shared screens `home.js` / `name.js` / `lobby.js` (n-way dispatch, `routeFromRoom`, lobby+letter → `basta-game`), `rooms-list.js`, `rooms.css`, `package.json` 2.14.0, README, shared tests. Route: gentle-ai-worker. DONE.
- T2 (S2, S3, S4, S5, S6) — Basta screens: `src/games/basta/screens/config.js` (`basta-config`: mode picker + «Lanzar dado»), `src/games/basta/screens/game.js` (`basta-game`: live letter, host «Tirar de nuevo» / «Iniciar partida», non-host waiting), `src/games/basta/basta.css` scoped styles, `tests/basta-online.test.mjs`. Route: gentle-ai-worker. DONE.
- T4 (S7) — Letter draw animation + clarity reveal on `basta-game` (`src/games/basta/screens/game.js`, `src/games/basta/basta.css`, `tests/basta-online.test.mjs`). Route: gentle-ai-worker. PENDING.
- T3 (S4, S5, S6) — Verify + commit. Parent ran the focused suites and the full glob suite (`node --test tests/*.test.mjs`: 664 tests, 658 pass, 0 fail, 6 pre-existing cancelled in `tests/music.test.mjs`), `node --check` on touched JS, `git diff --check` clean. Commit: see Log. Not visually checked in the browser and not published yet (migration 0030 not applied; deploy pending Ale's decision). Route: parent. DONE (verify + commit); publishing pending.

## Log

- L1 (verbatim): «Okay amor, entonces vamos a hacerlo funcional, crea las salas igual que con los otros juegos.»
- L2 (verbatim): «El se selecciona el modo de juego de basta, se lanza un dado (el host) es UN dado con todas las letras del alfabeto, la letra que salga aleatoriamente es la que se tiene que seguir para basta, este flujo es para ambos modos de juego de basta.»
- L3 (verbatim): «De momento hasta ahí amor. Sin puntajes todavía pero las abra más adelante»
- L4 (verbatim): «Oki amor. Una cosita extra si cae una letra que la familia no quiere se da la opción de tirar de nuevo o iniciar. Por ejemplo sale la ñ nadie la quiere se da opción a otra tirada o las n veces que sean, y cuando ya irl se decida esa letra el host puede iniciar la partida»
- L5 — Contract change (S6): the single-shot roll becomes re-rollable while in lobby plus a separate host start (`basta_start`); `basta_roll` no longer flips the state.
- L7 (verbatim): «te pido una animación de elección de letra que haga que se vea claridad en la elección»
- L8 — Ale asked whether stopping at the letter is expected: yes, S3 («De momento hasta ahí») set that scope on purpose; confirmed to him.
- L6 — Implemented T1 and T2; verification: focused 43/43 + `tests/basta-online.test.mjs` 12/12, full suite 658 pass / 0 fail / 6 cancelled (pre-existing), `node --check` and `git diff --check` clean. Commits: see the feature commit in `git log` (one unit: the build needs both writers' files together). Pending for Ale: apply migration 0030 to Supabase and deploy v2.14.0.

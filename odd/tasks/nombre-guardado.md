# Salta la pantalla de nombre cuando ya hay uno guardado

All games: if the phone already remembers a name, creating or joining a room goes straight in with «Jugando como …»; the name screen only shows when no name is saved.

## Specs

- **S1** — Ale's request (verbatim): «De todos los juegos quita la parte de ponte un nombre solo deja la opcion de jugando como, solo muestras la pantalla de ponte un nombre si no hay uno guardado.»
- **S2** — Behavior: the saved identity comes from `src/shared/saved-name.js` (`loadName()` / `loadAvatar()` / `savedIdentity()`). When a saved, non-empty name exists:
  - «Crear sala» (game home for Impostor, Subasta and Basta) creates the room directly with the saved name + saved avatar (if any) and lands in the lobby, exactly as the name screen would have done (same errors handled).
  - «Entrar» to a room (cartelera ticket, `/salas`, join code, `?sala=CODE` handoff) joins directly with the saved name + saved avatar and lands in the lobby.
  - When there is NO saved name, the `name` screen appears as today.
- **S3** — The «Cambiar» action beside «Jugando como …» still opens the name screen in edit mode (name + icon), and it still only saves locally. The Impostor lobby inline rename stays as it is.
- **S4** — If the direct create/join with the saved identity fails because of the name (e.g. duplicate name in the room: server message «Ese nombre ya está en la sala. Elige otro.»), route to the `name` screen prefilled with the saved name and show that calm message there so the player can pick another name and continue. Other errors keep the existing calm error treatment.
- **S5** — Keep every existing test hook/route name; no server changes.

## Tasks

- T1 (S1–S5) — Skip the name screen when a saved name exists: `src/shared/screens/name.js` (if needed), `join.js`, `home.js`; update `tests/join-flow.test.mjs`, `tests/name-screen.test.mjs`, `tests/home-screen.test.mjs`, and any other affected test in `tests/`. Route: gentle-ai-worker. PENDING.

## Log

- L1 (verbatim): «De todos los juegos quita la parte de ponte un nombre solo deja la opcion de jugando como, solo muestras la pantalla de ponte un nombre si no hay uno guardado.»

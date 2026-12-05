# Host can change the word mid-game ("re-deal")
Branch feature/pwa-impostor. Client-only change: no server deploy, no migration.

## Specs
- S1: "durante una sesion real de juego, paso que ya teniendo todo listo para iniciar, mi familia y yo dijimos 'mmmm este no mejor otro' y tuvimos que salir y rehacer todo de nuevo, habria la forma de quel host tuviera opocion de reiniciar o 'asignar' otra card a todos los jugadores partiendo de si es la misma categoria o diferente categoria?"
- S2: "ademas de una animacion o algo asi para que el resto de jugadores sepan que esta ocurriendo el cambio"
- S3: The host (and only the host) gets a "Cambiar palabra" button on the card screen (normal card and the expelled view). It opens a small sheet (reuse the `.info-overlay` / `.info-sheet` look) with two options: "Otra palabra (misma categoría)" and "Cambiar de categoría".
- S4 (same category): calls the existing `start-round` edge function with `{ room_code }` (config untouched). Show "Repartiendo…" and any `data.error` / invoke error inside the sheet (the AI can fail with a readable Spanish message). On success the host goes to `countdown` with the returned `round.started_at`.
- S5 (every other player): a client on the card, expelled, vote or result screen that receives a `rooms` UPDATE with `state === 'playing'` and a `started_at` DIFFERENT from the one it knows goes to `countdown` with that `started_at` and a label "El host está cambiando la palabra…" (the existing 3-2-1 countdown with haptics is the animation). `started_at` is the discriminator because the host's "continue" after an elimination also sets `playing` but does not change `started_at`.
- S6 (different category): the host action sets the room to `{ state: 'lobby', config: { recent_words } }` (keep `recent_words` if the config has them) and goes to `lobby`; clients on card/expelled/vote screens follow `state === 'lobby'` to `lobby` (result already does).
- S7: `restartRound` in vote.js ("Jugar otra ronda") currently writes `config: {}` which wipes `config.recent_words`; it must keep them.

## Tasks
- T1 (S5): pure `src/redeal.js` `isNewRound(known, incoming)` + `tests/redeal.test.mjs`. Commit: see git log (feat(room) re-deal)
- T2 (S3-S7): wiring in `src/screens/card.js`, `src/screens/vote.js`, `src/screens/countdown.js`, `src/state.js`, `src/style.css`. Commit: see git log (feat(room) re-deal)

## Log
- L1: "otra cambio que quiero mami, durante una sesion real de juego, paso que ya teniendo todo listo para iniciar, mi familia y yo dijimos \"mmmm este no mejor otro\" y tuvimos que salir y rehacer todo de nuevo, habria la forma de quel host tuviera opocion de reiniciar o \"asignar\" otra card a todos los jugadores partiendo de si es la misma categoria o diferente categoria? me explico? ademas de una animacion o algo asi para que el resto de jugadores sepan que esta ocurriendo el cambio"

# Host can change the word mid-game ("re-deal")
Branch feature/pwa-impostor. Mostly client-only: no migration. S10 changes the AI prompt in the `start-round` edge function, so it needs a redeploy of `start-round` to take effect.

## Specs
- S1: "durante una sesion real de juego, paso que ya teniendo todo listo para iniciar, mi familia y yo dijimos 'mmmm este no mejor otro' y tuvimos que salir y rehacer todo de nuevo, habria la forma de quel host tuviera opocion de reiniciar o 'asignar' otra card a todos los jugadores partiendo de si es la misma categoria o diferente categoria?"
- S2: "ademas de una animacion o algo asi para que el resto de jugadores sepan que esta ocurriendo el cambio"
- S3: The host (and only the host) gets a "Cambiar palabra" button on the card screen (normal card and the expelled view). It opens a bottom sheet (reuse the `.info-overlay` / `.info-sheet` look) with "Otra palabra (misma categoría)" and a section "O elige una categoría" (see S8 and S9).
- S4 (same category): calls the existing `start-round` edge function with `{ room_code }` (config untouched). Show "Repartiendo…" and any `data.error` / invoke error inside the sheet (the AI can fail with a readable Spanish message). On success the host goes to `countdown` with the returned `round.started_at`.
- S5 (every other player): a client on the card, expelled, vote or result screen that receives a `rooms` UPDATE with `state === 'playing'` and a `started_at` DIFFERENT from the one it knows goes to `countdown` with that `started_at` and a label "El host está cambiando la palabra…" (the existing 3-2-1 countdown with haptics is the animation). `started_at` is the discriminator because the host's "continue" after an elimination also sets `playing` but does not change `started_at`.
- S6 (different category): choosing a category chip writes `rooms.config` (new `category`, custom keys cleared, every other key kept) and deals at once with `start-round`; the host does NOT go to the lobby. Other players follow through S5. Clients on card/expelled/vote screens still follow `state === 'lobby'` to `lobby` for other flows (result already does).
- S7: `restartRound` in vote.js ("Jugar otra ronda") currently writes `config: {}` which wipes `config.recent_words`; it must keep them.
- S8: a category chip (all packs, same list as the config) deals a word of that category in one tap. If the deal fails, the previous config is written back and the error shows inside the sheet.
- S9: "Pedir a la IA" opens a topic field (2 to 40 letters) and the same Fácil / Medio / Difícil traffic light as the initial config, default Fácil. The chosen level is what the AI receives.
- S10: the AI word is everyday Mexican Spanish at every level: no technical terms, foreign words, brand names, or words that need an explanation. The medium and hard levels no longer ask for "rebuscada" or "poco común" words (the bidet case).

## Tasks
- T1 (S5): pure `src/redeal.js` `isNewRound(known, incoming)` + `tests/redeal.test.mjs`. Commit: see git log (feat(room) re-deal)
- T2 (S3-S7): wiring in `src/screens/card.js`, `src/screens/vote.js`, `src/screens/countdown.js`, `src/state.js`, `src/style.css`. Commit: see git log (feat(room) re-deal)
- T3 (S3,S6,S8): bottom sheet with category chips, direct deal with config rollback. Commit: 182c751
- T4 (S9): difficulty traffic light for the AI word in the sheet, default Fácil. Commit: 2382692
- T5 (S10): AI prompt asks for everyday Mexican Spanish; needs `start-round` redeploy. Commit: a7d9b76. `start-round` redeployed with `npx supabase functions deploy start-round --use-api` (bundler failed on the default path; the API upload worked). Closed when Ale confirms the AI words in play.
- T6 (S1,S2,S5): realtime channels get a fresh topic per mount, so a re-deal does not reuse a closed channel ("cannot add postgres_changes callbacks"). Commits: 80c9c43 (card), 81c4134 (every screen, `freshChannel` in src/supabase.js).

## Log
- L1: "otra cambio que quiero mami, durante una sesion real de juego, paso que ya teniendo todo listo para iniciar, mi familia y yo dijimos \"mmmm este no mejor otro\" y tuvimos que salir y rehacer todo de nuevo, habria la forma de quel host tuviera opocion de reiniciar o \"asignar\" otra card a todos los jugadores partiendo de si es la misma categoria o diferente categoria? me explico? ademas de una animacion o algo asi para que el resto de jugadores sepan que esta ocurriendo el cambio"
- L2: "me gustaria mas que un desplegable desde abajo [Image#2] como esta de la imagen, pero con la opcion de la categoria a elegir o pedir a la IA la palabra mi reyna hermosa" (the screenshot showed a centered dialog; the request is a bottom sheet). Decision: the sheet lists the categories and the AI option (S8, S9).
- L3: "amor al cambiar de categoria esta bien que me mande a la configuracion de la sala, bueno a el lobby como tal?" Answer given: the lobby is by design (S6 as first written). Ale then asked for the sheet, so S6 is rewritten: the chip deals at once and the host stays in the card flow.
- L4: "y amor, el semaforo no existe para el cambio de palabra solo para la config inicial" → S9.
- L5: "mi amor, quiza debemos ahcer un cambio en el prompt que se le envia a la ia, le pedi cosas que hay en un baño y me dio un bidet y no se que es eso jejeje" → S10. The medium and hard level texts in `supabase/functions/_shared/custom-word.js` asked for uncommon words; fixed in a7d9b76.
- L6: Ale: "mira mi amor, cuando el host quiere cambiar la palabra sale esto en consola" with `Uncaught (in promise) Error: cannot add \`postgres_changes\` callbacks for realtime:cardwatch:DEPR after \`subscribe()\`.` Root cause: `supabase.channel(name)` returns the closed instance while it is still registered, so the card re-subscribed to a dead channel. The same error appeared on the lobby after a category change (`realtime:room:ESHJ`). Fixed in T6.
- L7: Verification limit: no browser in this environment. Node tests (70) and vite build pass. The redeal, the difficulty selector and the channel fix are for Ale to play; the AI prompt needs a `start-round` redeploy.
- L8: Review: consent for the candidates after 80c9c43 was declined ("yo skipee la revision"). Not reviewed; no lineage was created. Delivery shape still open: about 3,200 authored lines past origin/main, past the ~400-line slice.

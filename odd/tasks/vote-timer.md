# Vote timer with skip (omitir voto) and draft rule
Branch main (approved by Ale). Needs migration 0013 and a redeploy of cast-vote, round-action and start-round.

## Specs
- S1: "me gustaria meter un tiempo de votacion, tambien configurable en las configuraciones de partida, por default 25 seg, agrega la opcion de omitir voto, en caso de que se acabe el tiempo y no seleccionaron o votaron, el voto en automatico va a voto omitido"
- S2: "todos los jugadores deben haber dado clic o tap sobre el boton 'Todos listos, a votar' y ya entran a la salita de votos con el tiempo en 25 seg restantes"
- S3: "si el jugador no voto su voto se omite, y ojo que este voto tambien cuenta para draft, es decir si 2 omiten y otros 2 votan al mismo es draft"
- S4: The config screen has "Tiempo para votar (seg)", default 25, allowed 10 to 120, stored in rooms.config.vote_seconds.
- S5: The vote opens for everybody only after every alive player has tapped "Todos listos, a votar". The server sets one deadline (rooms.config.vote_deadline, epoch ms) = now + vote_seconds, so every phone counts down the same clock.
- S6: The vote list has an "Omitir voto" button. When the time reaches 0, a player who has not voted is recorded as skipped automatically.
- S7: A skipped vote counts as a vote for nobody. It competes like a candidate: if nobody or a player shares the most votes, it is a tie (draft): nobody is eliminated and everyone goes back to the cards (S6 of eliminations.md).
- S8: After the deadline the server records every alive player who has not voted as skipped. A late vote is not accepted and cannot change a skip.
- S9: Every finished vote (tie, elimination or result) clears the deadline and the ready marks. The next vote starts again only when everybody is ready. "Otra votación" and "Terminar ronda" also send everyone to the cards.

## Tasks
- T1 (S3,S7): round rules: skip counts as a candidate, draft on a tie with nobody. `supabase/functions/_shared/round-rules.js` + tests (3 new). Commit: see git log.
- T2 (S5,S8,S9): migration 0013 (`players.ready_at`, `vote_ready(p_code)` RPC) and cast-vote/round-action/start-round clear the timer. Commit: see git log.
- T3 (S4): config screen field `vote_seconds`. Commit: see git log.
- T4 (S2,S5,S6): card "Todos listos" calls `vote_ready`; vote screen waits for the deadline, shows the countdown, "Omitir voto" and the automatic skip. Commit: see git log.

## Log
- L1: Ale's proposal (verbatim): "todos los jugadores deben haber dado clic o tap sobre el boton 'Todos listos, a votar' y ya entran a la salita de votos con el tiempo en 25 seg restantes, si el jugador no voto su voto se omite, y ojo que este voto tambien cuenta para draft, es decir si 2 omiten y otros 2 votan al mismo es draft"
- L2: Ale agreed to the rules ("de acuerdo") and to the migration and the redeploy ("tienes todos mis permisos").
- L3: Decision (implementer): a skip is stored with the nil UUID in `votes.target`, so the table needs no change. The deadline is one epoch-ms value so clocks on the phones only affect the display, never the result.
- L4: Limit: no browser and no Deno here. Rules tested with node --test; server files checked with esbuild; the flow must be played.
- L5: The earlier "stuck after everyone voted" report was old code kept by the service worker, not this logic (captured with 4 browsers).
- L6: Migration history repaired on production: 12 orphan remote versions marked reverted (their objects stay; full schema and data backup taken first); local 0001-0003, 0007, 0010-0014 marked applied after checking every named object exists. db push --dry-run: up to date.
- L7: Stale tabs (pages from before the protocol header) cannot join or create rooms: migration 0014 gates join_room, room creation and player inserts on the x-app-proto header. CORS allow-list in the three functions includes it (5867687).
- L8: Migration 0015: players can only be inserted into a room still in the lobby (the direct insert policy did not check the state).
- L9: Bugs fixed while playing the full round (e2e/game.spec.mjs): a new vote's timer and the host heartbeat no longer send players back to the cards after a tie (1ebeccb, bd7b018); the waiting screen names who is missing (1ebeccb).
- L10: Verified in production with four browsers: tie by skips, host waits after a heartbeat, vote against the impostor, result screen, "Jugar otra ronda" back to the lobby, host leaves and the room is deleted (e4ce493, 0 rooms left).
- L11: Not verified: the late-join message in a real phone; the flash after a tie (card placeholder changed, not reproduced); two-impostor eliminations (next-vote and continue buttons).

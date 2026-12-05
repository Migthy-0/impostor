# Eliminations with multiple impostors

With 2 or more impostors, a vote that eliminates one player no longer ends the
round. The game announces who was eliminated, anyone can reveal their role,
and the host decides whether to vote again or end the round. One impostor
keeps the original flow.

## Specs

- S1: with 2 or more impostors, an elimination announces who was eliminated ("fue eliminado") with an option to reveal whether that player was an impostor or not.
- S2: the reveal is optional and shows the truth only after someone asks for it; the impostor identity is never stored where players can read it before the reveal.
- S3: after an elimination the game continues while impostors remain alive and are fewer than the remaining crewmates; only the host gets "Otra votación" (vote again among the players still in the game) and "Terminar ronda".
- S4: a second vote excludes eliminated players as voters and as targets.
- S5: with one impostor, the original flow is unchanged (elimination ends the round).
- S6: a tie does NOT end the round and nobody is eliminated. The vote is cleared, everyone goes back to the cards, and the card shows "Empate: nadie fue eliminado. Vuelvan a votar cuando estén listos." until the next vote starts. (Changed from the first rule, where a tie ended the round.)
- S7: "Terminar ronda" ends the round; the crew wins only if every impostor was eliminated.
- S8: the impostor count rule `2*impostors < players` is unchanged; the config screen keeps the free number input.

## Tasks

- T1 (S1-S8): feature document. Done in 7fc64af.
- T2 (S3,S5,S6): pure round rules module with node tests (RED then GREEN). Done in 7fc64af (10/10).
- T3 (S4,S5,S6): cast-vote uses alive players and the continuation rule. Done in 1bf4413, syntax-checked only.
- T4 (S1,S2,S3,S7): round-action Edge Function (reveal, next-vote, end-round). Done in 1bf4413, syntax-checked only.
- T5 (S3): start-round clears elimination state when a round starts. Done in 1bf4413.
- T6 (S4): vote screen hides eliminated players and their votes. Done in 13ef71c.
- T7 (S1,S2,S3,S7): result screen shows the eliminated phase, reveal and host controls. Done in 13ef71c, build green; not yet checked in a browser.
- T8 (S5,S6,S7): verification. Node tests and vite build green; Edge Functions not executed (no Deno, no Supabase CLI here); browser flow not run. OPEN until deployed and played.

## Slice boundary

The feature spans 5 commits (7fc64af, 1bf4413, 13ef71c) and about 700 authored lines since origin/main, past the ~400-line slice. Choose the delivery shape (one PR or a chain) before publishing.

## Log

- L1: Ale (family game): with 2 impostors, after one vote the game closed. Not reproduced: the code path does not explain it; needs the room data or the deployed logs. Ale asked for the feature: "que diga que fue eliminado, con opción de revelar si era impostor o no, desde la configuración inicial o cuando se seleccione +1 impostor".
- L2: Decision (Ale): when an impostor is eliminated and another impostor is alive, the host decides between another vote and ending the round.
- L3: Decisions by the implementer: the reveal reads the hand server-side and is never stored in rooms.config before it is requested; a second vote reuses state `playing` (no migration).
- L4: Rule decided by the implementer, not asked: continuation needs 2+ impostors, at least one alive, and fewer alive impostors than crew. A tie still ends the round as before. Eliminating a crewmate also continues while impostors stay below the crew count.
- L5: Verification limit: no Deno, no Supabase CLI and no browser in this environment. The Edge Functions were checked for syntax with esbuild only, and the rules were tested with node --test. Deploying the functions and playing a 2-impostor round is the only real check left.

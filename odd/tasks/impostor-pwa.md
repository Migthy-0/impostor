# Impostor PWA

PWA party game: one phone hosts, everyone joins with a room code, word is
dealt to crewmates, impostors see their card, vote phase reveals the result.

## Specs

- S1: "al entrar a la pagina tienes 2 opciones host o join" — home screen with Host and Join entry points.
- S2: name is asked right after choosing Host or Join, for both roles ("una tercer opcion de custom para elegir nombre").
- S3: host lobby shows a room code; players join live; list updates in realtime ("se puede configurar categorias/temas, numero de impostores").
- S4: host configures category/word pack and number of impostors, then starts ("una vez se define la config se 'inicia'").
- S5: countdown 3-0 with animation and vibration on start ("se hace un conteo de 3-0... para meter esa dopamina").
- S6: crewmates see the same word for the category; impostors (N) see an "IMPOSTOR" card ("a cada jugador se le muestra la misma palabra... menos al numero de impostores").
- S7: card is revealed only when its owner taps reveal, and can be hidden again ("solo la ve quien presiona 'Revelar'").
- S8: vote phase: every player votes for another player by name (not self); most-voted result highlighted; impostor revealed if caught.
- S9: deal logic runs server-side (Edge Function); a client can never read another player's word (RLS).
- S10: room state syncs via Supabase Realtime (presence for lobby, broadcast/events for state).
- S11: word packs live in a JSON per category; host may add custom words.
- S12: public HTTPS deployment from day one.
- S13: anonymous player id persisted in localStorage, no full auth.

## Tasks

- T1 (S10,S13): Scaffold Vite PWA project + Supabase client + env config.
- T2 (S1,S2): Home screen (Host/Join) + name step.
- T3 (S10,S3): Room creation + join by code + realtime lobby presence.
- T4 (S3,S4,S11): Host config screen (category, impostors) + start action.
- T5 (S5,S6,S7,S9): start-round Edge Function (deal) + countdown + card reveal screens.
- T6 (S8): Vote phase screens + result reveal.
- T7 (S12): PWA manifest, service worker, installability, deploy config.
- T8 (S11): Word pack JSON (initial categories) + custom words (host).

## Log

- L1: "Hola Aricita el dia de ayer se me ocurrio algo, hacer una PWA del juego impostor. al entrar a la pagina tienes 2 opciones host o join, que te parece una tercer opcion de custom para elegir nombre (que esto creo que al final no influye en nada) una vez estando todos los jugadores dentro se se puede configurar categorias/temas, numero de impostores una vez se define la config se 'inicia' y cuando se inicia se hace un conteo de 3-0 ya sabes para meter esa dopamina, a cada jugador se le muestra la misma palabra perteneciente a esa categoria o tema menos al numero de impostores a ellos se les muestra literal su card la palabra 'impostor'"
- L2: Decision: Supabase (Realtime broadcast + presence, RLS for private words, Edge Function for the deal) over Firebase RTDB.
- L3: Decision: name step moved to right after Host/Join choice (applies to both roles); name matters later for voting.
- L4: Decision: v1 includes full vote phase ("Votación completa") and public HTTPS deploy from day one ("Deploy público ya").
- L5: Scaffold committed on feature/pwa-impostor; `pnpm build` green.
- L6: Backend provisioned and verified end-to-end (11/11): migrations 0001-0003 applied, Edge Function start-round deployed (v3, verify_jwt), E2E curl suite green: 3 anon users, room create, join + spoof blocked, deal executed, per-player RLS hands (exactly 1 card each, unique impostor), state → playing. Supabase project ref kicehqdvfoqzgkyzowsk; frontend creds in .env (user-created); anonymous sign-ins enabled. Impostor rule fixed to 2*impostors < players.
- L7: Vote phase verified end-to-end (6/6): Edge Function cast-vote deployed and committed (identity-verified votes, self-vote rejected, public votes_cast counter, server tally on last vote, winners/impostors/caught result, state → result). dev server ran with injected env vars (confirmed VITE_SUPABASE_URL/key reach the client bundle). Test data cleaned.
- L8: Ale reported 4 regressions/requests; all fixed and verified (6/6 e2e, build green):
  1. Realtime lobby frozen → supabase_realtime publication was EMPTY; added rooms + players (migration 0004).
  2. Browser reload duplicated a player → join_room RPC with server-side password check, lobby-only guard, and idempotent upsert (PK room_code,id); main.js now resumes saved sessions straight into lobby/card/result.
  3. Room password optional → rooms.password + host field in config + joiner field.
  4. Impostor picker capped at 3 → free number input; server stays the authority (2*impostors < players).
- L9: Ale reported 2 more; fixed:
  1. Edge Function CORS blocked the browser (no Access-Control-Allow-Origin on preflight) → both functions answer OPTIONS and return CORS headers; curl-verified `access-control-allow-origin: *` on start-round and cast-vote.
  2. Ale wanted the room CODE optional ("no puede ser que el host decida si pone codigo o no") → `is_public` rooms: host opts in at creation; joiners see a live list of open lobbies and tap to join without a code (private rooms keep the 4-letter code).
- L15: Ale feedback (v3): (1) "no encuentra salas públicas" — reproduced via API: create+select with is_public works; the list was empty because no public room existed at that moment; added 5s refresh + clearer empty state. (2) "todo muy plano, flotando sobre lienzo" — new visual direction: layered radial glows + vignette background, elevated/pressed button treatment, gradient logo, fixed topbar for back buttons, config rebuilt as grouped card rows (icon + control, players card with live list). (3) "quita la contraseña ya" — password removed from UI join/config, migration 0006 drops the column and simplifies join_room. Build green, headless-verified (SVGs render, no console errors), committed.
- L10: Ale reported `[object Promise]` on all 3 browsers after starting a game → the card screen's render function was async, so `go()` mounted a Promise as DOM content (mid-game resume lands straight on card). Rewrote the render sync: fetch runs inside, hydrates the container. Build green, committed.
- L11: Same root class on vote screen: empty button list on mid-game resume (roomPlayers never populated outside the lobby). Vote screen now fetches its own players and self-hydrates; also auto-navigates to result when its own cast-vote returns done:true. Build green, committed.
- L12: Ale confirmed the vote buttons worked but the result screen waited forever → it only listened for FUTURE realtime updates; the tally event had already fired. Added an initial room fetch that hydrates the result immediately + realtime for later changes. Build green, committed.
- L13: Ale requested UI/UX polish (no emoji, SVG icons, info, animations, countdown dopamine). Applied gentle-ui-design guidance: lucide-static icons everywhere (crown/vote/trophy/timer/users/lock/globe/copy/check/secret), back affordances, custom checkbox, impostor stepper, copy-code chip, elastic countdown pop + haptics + blast-out on zero, screen/row entrance transitions, chosen-vote state, result verdict with tally rows, prefers-reduced-motion honored. Build green, committed.
- L14: "ya no se ve nada" → icons.js passed 'ic logo-mask' (two tokens) to classList.add → InvalidCharacterError killed every screen. Fixed: split tokens. Also Ale missed a restart button → play-again now visible for the host on result: rooms.update(state=lobby) + everyone follows via realtime (result screen handles lobby transition). Verified in headless Chrome: home renders 4 SVGs, zero console errors.
- L16: Ale feedback (v4): host exit left joiners stranded ("la sala con jugadores fantasmas") + host could not create a room after leaving + tagline disliked. Fixed: leaveRoom() — host DELETE destroys the room (FK cascade), joiners evicted home via rooms DELETE realtime payload; migration 0007 host-delete policy, 0008 drop overloaded join_room signature (PostgREST ambiguity), 0009 + GRANT DELETE ON rooms; "create room" always picks a fresh code (stale memory code hit the destroyed PK); new tagline "Todos saben la palabra. Menos uno." E2E 5/5 (joiner-delete blocked, host-delete cascades, re-create after destroy). Learned: Supabase anon-signup rate limit (429) needs ≥60s stagger between test users.
- L17: Ale reported: (1) topbar ReferenceError — ui.js used icons without importing them; fixed import direction (ui.js → icons.js, no cycle). (2) Room insert 400 PGRST204 — stale `password: null` field in name.js insert after the column was dropped; removed. Verified headless: no Uncaught, zero password refs in page.
- L18: Ale feedback (v5): "no hay salas públicas" — his room was created is_public:false (the creation-time checkbox is easy to miss) and config had NO way to flip it (and a dead code path never rendered the public badge): added a live "Sala pública" checkbox row to Config that UPDATEs rooms.is_public and reverts on error; joiners' 5s poll now sees the room. Also fixed the impostor stepper poking outside its card: the 100%-flex-basis warn hint squeezed .cfg-main; .cfg-row now wraps. Build green, headless: no Uncaught, 4 SVGs.
- L19: Ale feedback (v6): (1) card reveal crashed — vibrate() not defined in card.js (copied from countdown without the local helper); use navigator.vibrate?.(). (2) Room codes looked like UUUU/IIII — pick() was letter.repeat(4); now 4 distinct letters. (3) Card lacked context: sub line now shows "Category — Player". (4) Config: category select was a naked globe with a native-looking dropdown; category row now uses per-category lucide icons that repaint on change, labeled "Categoria de la palabra"; public toggle uses megaphone. (5) Player label too close to "En la sala" — spacing/gap fixes.
- L20: Ale feedback (v7): card screen duplicated the player name (above card AND inside) and the impostor copy lacked punch. Fixed: hint above card = "Carta de X · sala YYYY"; inside sub = category only (now fetched fresh from rooms so mid-game resume no longer shows a blank category); impostor sub = "No tienes palabra — inventa y que no te descubran".
- L21: Ale: "ya estando dentro no puedo salir" — the card screen had no exit at all. Added the shared Salir topbar (leaveRoom + go home); host leaving there destroys the room per L16.
- L22: Ale feedback (v8): the pink impostor card telegraphed the role to anyone glancing from the side. Fixed: ALL revealed cards now share one identical dark diagonal-striped surface and border — no accent tint, no glow, no border change; the role shows only through the words/mask glyph. Color tells nobody; the game's clue is the word itself.
- L23: Ale: config.js crashed on icons.megaphone — the icons.js edit adding that helper silently failed earlier, so config referenced a function that never existed. Added the megaphone import + entry. Lesson: when an edit tool call errors, re-verify every dependent change of that same batch.
- L24 (design handoff): Ale chose artboard design/config/03-rail-abierto.html (from design/config/, canvas) — implemented in the real stack: config.js rebuilt as an open rail (no nested cards): labeled fields with accent-2 icons, big rail-select, impostor "lever" (gauge + menos/más drama scale, gauge blushes danger pink near the 2×I limit), animated public switch (swx), "tú" pill on the own player row. Tokens per design/system.md. Design companion artifacts: design/system.md + system.html synced from src/style.css; artboards 01/02 kept as alternatives. Build green, headless clean.
- L25: Ale: the native <select> dropdown popup is OS-drawn (square, sharp) and clashes with everything. Replaced the category select with pill chips (one per category, icon + name, aria-pressed selection, cyan ring on the active one); category mutations unchanged.
- L26: Ale: after voting, "se lanza de nuevo la cuenta atrás" — the lobby's rooms channel survived navigation, so cast-vote's rooms UPDATE re-fired go('countdown') on later screens (network log showed countdown.js refetching hands/rooms right after cast-vote). Lobby now unsubscribes before routing on non-lobby state (realtime hander + initial fetch); config drops its players channel when starting. Also added a screen quiver synced to each countdown haptic tick (reduced-motion honored).
- L27: Ale: casting a vote died with a CORS preflight failure. Root cause: cast-vote had been redeployed from the repo source to add `word`, but the repo sources NEVER contained CORS — it existed only in the previously deployed copy, so the redeploy stripped it. Fixed properly in source for BOTH functions (cast-vote, start-round): a `corsHeaders` constant, early `OPTIONS` 200, and the headers on success and error responses. Verified by curl preflight (200 + allow-origin) and a full browser-origin cycle: start-round 200, votes 200 with allow-origin, tally done:true, result word = 'Tacos'. Learned: deployed-only patches are lost on the next deploy — every behavior the client depends on must live in the repo.

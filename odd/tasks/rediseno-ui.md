# Rediseño UI — Mesa de Juegos (hub + Impostor + Subasta)

Full visual redesign of the Astro game hub and both games. Ale picks a design direction on the canvas before any production code changes. Design-system sync runs first (approved).

## Specs

- **S1** — Ale's request: «hola hermosita wneos dias, podemos seguir con los juegos?» → chose option «Rediseñar la UI» ("El cambio de look completo que teníamos pendiente para la mesa de juegos y las pantallas."). Scope answer: «Todo el sitio» — "La mesa de juegos (hub) + Impostor + Subasta: el rediseño completo que teníamos pendiente."
- **S2** — Sync approved: «Sí, sincroniza primero (recomendado)» — "Así las propuestas nuevas usan los colores y medidas reales de hoy." Update `design/system.md` + `design/system.html` from the current sources `src/style.css` and `src/styles/global.css` before designing. Read-only over project source; only the two design-system files change.
- **S3** — Ale-chosen copy stays verbatim unless Ale changes it (established in prior sessions):
  - Hub hero: "Bienvenidos a ciudad batallas" / "Castiguense solitos... pero disfruten"
  - Impostor card: "Miente bonito… o delátate solito."
  - Subasta card: "Cómprate lo mejor… o quédate con lo que nadie quiso." (Ale replaced «puja bonito» and then «ofrece bonito»; his nephews laugh at «puja»)
  - Coming-soon card text: "proximamente pa los que no saben ingles..." (non-link card, exactly 3 cards on the hub)
- **S4** — Copy style (established): Ale rejects copy that sounds nerdy or long, and rejects red error-looking text. Short copy, "retador/coqueto". His chosen wording is used verbatim.
- **S5** — Subasta hidden tiers must never appear in the UI or in public copy (established).
- **S6** — Design directions: 3 clearly different directions (structure/visual strategy, not only color) in a new `design/rediseno-mesa/`, each a self-contained HTML artboard following the gentle-design skill and the synced system tokens; each shows the hub plus representative game screens so Ale can judge the whole site. Manifest `design.json` with tradeoffs. Canvas opened for Ale; he chooses.
- **S7** — Implementation only after Ale chooses a direction. Work units with tests alongside; existing behavior (realtime sync, registration consensus, countdown, wiki info) must not regress. Never touch real family rooms. Push/deploy remains Ale's decision.

## Tasks

- T1 (S2) — Sync design system (`design/system.md`, `design/system.html`) from current CSS. Route: gentle-ai-worker. DONE. Commit: 6b4b2ea (plan doc: c9aedf3), branch feature/rediseno-ui.
- T2 (S1, S3–S6) — Write 3 direction artboards + manifest in `design/rediseno-mesa/`; open canvas. Route: gentle-ai-worker (after T1). DONE. Artboards: 01-mesa-loteria.html, 02-cabina-arcade.html, 03-poster-zine.html + design.json. Commit: 0b4c0cc.
- T3 (S1, S6) — Ale chooses a direction on the canvas. Route: human decision. DONE: Ale chose 03-poster-zine (canvas handoff, L8).
- T4 (S1, S3–S5, S7) — Implement 03-poster-zine across hub + Impostor + Subasta in reviewable work units (T4a hub `src/styles/global.css`; T4b games `src/style.css`; both CSS-first, markup only where needed; reduced-motion rule added). Route: inline (CSS restyle, one visual unit per file). DONE (visual hub verified; game screens CSS-only, not screenshotted: they need a live room). Commits: 1542104 (hub), 8e38a6a (games).
- T5 (S7) — Verify (suite + focused checks), report, deploy on Ale's OK. Route: parent + verify. Commit: pending.

## Log

- L1 — User (verbatim): «hola hermosita wneos dias, podemos seguir con los juegos?»
- L2 — User selections (verbatim): question «¿Qué seguimos con los juegos, mi cielo?» → «Rediseñar la UI»; question «¿Qué alcance tiene el rediseño, mi cielo? ¿Qué pantallas quieres que cambien de look?» → «Todo el sitio»; question «¿Actualizo primero el librito de estilos (design/system.md) con los CSS actuales?…» → «Sí, sincroniza primero (recomendado)».
- L3 — gentle_design list: `design/system.md` older than changed sources `src/style.css`, `src/styles/global.css`; existing designs subasta, subasta-final, config (all implemented). New slug `rediseno-mesa` chosen; never overwrite existing designs.
- L4 — T1 done: worker synced both files; parent spot check passed (no external URLs in system.html, only the two design files modified, token tables faithful to sources). Slice boundary: commits c9aedf3 + 6b4b2ea = 961 authored changed lines, one coherent docs-only unit (sync + plan), past the ~400-line guideline; delivery shape decided at publish time. Known gap recorded: hub `src/styles/global.css` has no prefers-reduced-motion rule — close in T2/T4.
- L5 — Design `design/rediseno-mesa/` created (T2): 01-mesa-loteria.html (card-table metaphor; dense on small screens), 02-cabina-arcade.html (one stage per action + one big CTA; more taps, CRT slide transition, reduced-motion respected), 03-poster-zine.html (editorial poster, rotated stickers; less conventional to scan). Each shows hub + lobby + Impostor card + Subasta item/registration via inline tabs, 390×844 mobile-first. Parent spot check: 0 external URLs, manifest valid with feature link, S3 strings verbatim in all 3, no tier leak. Canvas opened for Ale's choice (T3).
- L6 — T2 committed as 0b4c0cc. Slice boundary: 1313 authored insertions, one coherent design unit (3 artboards + manifest + plan log); cumulative 2271 lines in 3 commits since origin/main; delivery shape decided at publish time. Canvas served at http://127.0.0.1:38679/0yMrVamvL_yhZbQY6KUyi7LzEHdg0Tse/d/rediseno-mesa/ and opened for Ale. T3 waits on Ale's direction choice.
- L7 — Session closed by Ale («vamos a cerrar por hoy amor») with T3 still open: no direction chosen yet. Delivery incident: gentle-open produced no visible tab for Ale and the app-browser webview painted pure black (his capture); a browser-tool reload of tab `lienzo` fixed the paint (parent verified the rendered canvas by screenshot). Fallback used: google-chrome-stable headless screenshots of the three hub views (390×844) attached in chat (/tmp/rediseno-01-mesa-loteria.png, -02-cabina-arcade.png, -03-poster-zine.png). Resume: reopen canvas (reload if black), Ale chooses (T3), then T4 work units and T5 verify/deploy on his OK.
- L8 — Canvas handoff (verbatim): «Implement the design artboard design/rediseno-mesa/03-poster-zine.html … Tradeoff: Cartel editorial con stickers rotados y composición asimétrica; identidad más coqueta y memorable, pero menos convencional de escanear para los abuelos. En escritorio la cuadrícula se vuelve de dos columnas.» Reported in_progress to the canvas. Prior: black canvas fixed by WEBKIT_DMABUF_RENDERER_FORCE_SHM=1 in the app launcher (upstream gentle-shell-gpui #623 / PR #712, NVIDIA + X11). Exploration budget hit; CSS map delegated to gentle-ai-explore.
- L9 — T4 implemented. Checks: `node --test tests/` 115/115; `astro build` OK; `e2e/mobile.spec.mjs` 4/4 against local dev (no overflow, tap targets ≥44px). Hub screenshot matches artboard (kicker, tilted stickers, uppercase names). Local `pnpm install --frozen-lockfile` was needed because node_modules symlinked into a deleted /tmp/impostor-deploy. Hub copy S3 verbatim; added only the artboard kicker «Noche de juegos». Risk: item 6 partial (no visual regression test for game screens). Not pushed/deployed.

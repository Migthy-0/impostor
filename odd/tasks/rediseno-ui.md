# Rediseño UI — Mesa de Juegos (hub + Impostor + Subasta)

Full visual redesign of the Astro game hub and both games. Ale picks a design direction on the canvas before any production code changes. Design-system sync runs first (approved).

## Specs

- **S1** — Ale's request: «hola hermosita wneos dias, podemos seguir con los juegos?» → chose option «Rediseñar la UI» ("El cambio de look completo que teníamos pendiente para la mesa de juegos y las pantallas."). Scope answer: «Todo el sitio» — "La mesa de juegos (hub) + Impostor + Subasta: el rediseño completo que teníamos pendiente."
- **S2** — Sync approved: «Sí, sincroniza primero (recomendado)» — "Así las propuestas nuevas usan los colores y medidas reales de hoy." Update `design/system.md` + `design/system.html` from the current sources `src/style.css` and `src/styles/global.css` before designing. Read-only over project source; only the two design-system files change.
- **S3** — Ale-chosen copy stays verbatim unless Ale changes it (established in prior sessions):
  - Hub hero: "Bienvenidos a ciudad batallas" / "Castiguense solitos... pero disfruten"
  - Impostor card: "Miente bonito… o delátate solito."
  - Subasta card: "Puja bonito… o quédate con lo que nadie quiso."
  - Coming-soon card text: "proximamente pa los que no saben ingles..." (non-link card, exactly 3 cards on the hub)
- **S4** — Copy style (established): Ale rejects copy that sounds nerdy or long, and rejects red error-looking text. Short copy, "retador/coqueto". His chosen wording is used verbatim.
- **S5** — Subasta hidden tiers must never appear in the UI or in public copy (established).
- **S6** — Design directions: 3 clearly different directions (structure/visual strategy, not only color) in a new `design/rediseno-mesa/`, each a self-contained HTML artboard following the gentle-design skill and the synced system tokens; each shows the hub plus representative game screens so Ale can judge the whole site. Manifest `design.json` with tradeoffs. Canvas opened for Ale; he chooses.
- **S7** — Implementation only after Ale chooses a direction. Work units with tests alongside; existing behavior (realtime sync, registration consensus, countdown, wiki info) must not regress. Never touch real family rooms. Push/deploy remains Ale's decision.

## Tasks

- T1 (S2) — Sync design system (`design/system.md`, `design/system.html`) from current CSS. Route: gentle-ai-worker. Commit: pending.
- T2 (S1, S3–S6) — Write 3 direction artboards + manifest in `design/rediseno-mesa/`; open canvas. Route: gentle-ai-worker (after T1). Commit: pending.
- T3 (S1, S6) — Ale chooses a direction on the canvas. Route: human decision.
- T4 (S1, S3–S5, S7) — Implement chosen direction across hub + Impostor + Subasta in reviewable work units. Route: gentle-ai-worker units (after T3). Commit: pending.
- T5 (S7) — Verify (suite + focused checks), report, deploy on Ale's OK. Route: parent + verify. Commit: pending.

## Log

- L1 — User (verbatim): «hola hermosita wneos dias, podemos seguir con los juegos?»
- L2 — User selections (verbatim): question «¿Qué seguimos con los juegos, mi cielo?» → «Rediseñar la UI»; question «¿Qué alcance tiene el rediseño, mi cielo? ¿Qué pantallas quieres que cambien de look?» → «Todo el sitio»; question «¿Actualizo primero el librito de estilos (design/system.md) con los CSS actuales?…» → «Sí, sincroniza primero (recomendado)».
- L3 — gentle_design list: `design/system.md` older than changed sources `src/style.css`, `src/styles/global.css`; existing designs subasta, subasta-final, config (all implemented). New slug `rediseno-mesa` chosen; never overwrite existing designs.
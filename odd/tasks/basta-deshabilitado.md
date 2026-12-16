# Basta deshabilitado temporalmente en el menú

Ale is about to publish v2.13.0 and test with his family; Basta is not ready yet, so it must not be reachable from the menu.

## Specs

- **S1** — Ale's request (verbatim): «ajusta todo lo que tengas que ajustar amor, para poder publicar, ya esta mi familia reunida me gustaria probarlo, deja de momento deshablitado el de basta por que aun no esta list».
- **S2** — Scope: hide the Basta game card from the hub (`src/pages/index.astro`) so the menu only offers Impostor and Subasta. Keep the rest of the app unchanged; make the change easy to revert later (a single obvious spot). The `/basta/` route and its code stay in the repository untouched.
- **S3** — Update whatever tests and docs depend on the hub cards (e.g. the hub card count/text assertions and README mentions of the hub menu) so the suite is green, keeping the existing copy style.

## Tasks

- T1 (S1–S3) — Hide the Basta hub card, fix affected tests/docs. Route: gentle-ai-worker. DONE. Basta card removed from `src/pages/index.astro` (restore comment left in place), `pencilLine` import dropped, hub card tests in `tests/brand.test.mjs` updated (plus a new test that the menu links only Impostor and Subasta), README note added. Evidence: `node --test tests/*.test.mjs` 618 pass / 0 fail / 6 cancelled (pre-existing music).

## Log

- L1 (verbatim): «ajusta todo lo que tengas que ajustar amor, para poder publicar, ya esta mi familia reunida me gustaria probarlo, deja de momento deshablitado el de basta por que aun no esta list»
- L2 — Migration `0029_rename_player` applied to the production Supabase project (`kicehqdvfoqzgkyzowsk`) by the parent; verified `rename_player(text,text,text)` exists, security definer, same privilege shape as `join_room`.

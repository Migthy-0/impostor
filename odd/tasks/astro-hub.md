# Astro Hub

Migrate the Impostor PWA into a single Astro site: a landing page with a
game menu (the hub) that links to the game, which keeps its vanilla JS SPA.

## Specs

- S1: "quiero crear una web mas completa" — a fuller web than the single-game app.
- S2: "migramos a algo como astro?" — migrate to Astro (decision: one Astro site).
- S3: "una pagina de inicio con un menu super chulo que lleve a diferentes jueguitos" — landing page with a nice menu linking to several games.
- S4: "todos pensando asi para compartir con la familia" — games meant to be shared with family.

## Tasks

- T1 (S2): Scaffold Astro: deps, astro.config.mjs (PWA + build version), scripts, vercel framework; remove vite.config.js + index.html.
- T2 (S3): Hub layout + landing page with a game-card menu (Impostor + upcoming placeholders).
- T3 (S2,S3): Impostor game page: impostor.astro mounts the existing main.js SPA (CSS moved to the page).
- T4 (S2): Preserve PWA manifest + version.json build stamp (__APP_BUILD__ define).
- T5: Verify: pnpm build green, dev server renders hub + game, pnpm test green.
- T6: Update README + e2e base URL for the new route/port.

## Log

- L1: "quiero crear una web mas completa, primero lo primero migramos a algo como astro? por que quiero poner una pagina de inicie con un menu super chulo que lleve a diferentes jueguitos que tengo en mente, todos pensando asi para compartir con la familia hablar y cosas asi"
- L2: Decision: one Astro site (monolith), keeping the game's vanilla JS untouched; Ale chose "hazlo tú" (I execute).
- L3: Implemented and verified (T1-T5 closed): `pnpm build` green (2 pages: `/` and `/impostor/`), PWA manifest + sw.js generated, version.json + __APP_BUILD__ inlined. Gotcha: Astro defaults Vite envPrefix to "PUBLIC_", so `import.meta.env.VITE_*` was NOT inlined into the client bundle (Supabase URL/anon key never reached it); fixed with `vite: { envPrefix: ['PUBLIC_', 'VITE_'] }`. 79/79 unit tests green; headless render confirmed (hub shows 3 cards, game shows Crear sala/Unirme). @vite-pwa/astro v2 exports `AstroPWAIntegration` (named), not a default.
- L4: Committed on feature/astro-hub in 2 slices (428 authored lines): 6f4a35a (migration) and a0f6882 (docs + e2e). Not pushed.
- L5: RDD review stopped at preflight (`lens_context_budget_exceeded`: the vite→astro dependency swap rewrote pnpm-lock.yaml with ~5000 lines plus ~430 authored lines). No review authority was created (nothing to undo). Ale chose to disable RDD for this clone (`gentle-ai review mode disable --scope clone`); ordinary policy now governs delivery.

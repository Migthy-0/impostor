# Astro Games — migración y reorganización

Migrar el hub y los juegos a un proyecto Astro con ClientRouter y Tailwind
gradual, reorganizando el código en una carpeta por juego.

## Specs
- S1: "ya va siendo hora de mgirar todo a un proyecto de astro, con client router y el repo de midu https://github.com/midudev/tailwind-animations"
- S2: "creamos su entrada principal que viene el menu, y luego los jeugos separadas, impostor, subasta y basta"
- S3: Tailwind gradual: el hub y Basta nacen con Tailwind 4 + tailwind-animations; Impostor y Subasta conservan `src/shared/styles/game-shell.css` (el antiguo `src/style.css`) hasta migrarse uno por uno.
- S4: Una carpeta por juego: `src/games/impostor`, `src/games/subasta`, `src/games/basta` y `src/shared`; rutas `/`, `/impostor/`, `/subasta/` y `/basta/`.
- S5: Todo el trabajo en la rama `refactor/astro-games`, con commits pequeños; `main` no se toca.

## Tasks
- T1 (S4): Reestructurar carpetas con `git mv` (shared, games/impostor, games/subasta, games/basta) y actualizar todas las referencias e imports; sin cambios de comportamiento. Route: gentle-ai-worker. DONE: 280/280 tests, build emite `/`, `/impostor/`, `/subasta/`, `/basta/`; dev 200 en las cuatro rutas.
- T2 (S1,S2,S3): Tailwind 4 + tailwind-animations + restyle de la entrada hub. Route: pendiente.
- T3 (S1): Astro ClientRouter con limpieza de ciclo de vida. Route: pendiente.
- T4 (S1-S5): Documentación + verificación final. Route: pendiente.

## Log
- L1: "oki amor, primero hay que organizar todo mi repo se llama impsotor verdad? y es este /mnt/repos/impostor yo creo que ya va siendo hora de mgirar todo a un proyecto de astro, con client router y el repo de midu https://github.com/midudev/tailwind-animations creamos su entrada principal que viene el menu, y luego los jeugos separadas, impostor, subasta y basta oki?"
- L2: "Gradual (recomendado); Carpeta por juego (recomendado); Sí, rama refactor/astro-games"
- L3: T1 completado: 39 archivos movidos con `git mv` a `src/shared`, `src/games/{impostor,subasta,basta}` y `src/shared/styles/game-shell.css`; imports, páginas, script de sync, README y tests actualizados. Sin cambios de lógica ni de rutas públicas; 280/280 tests, build con 4 rutas y dev 200 sin errores de import.

# Cierre integral de pendientes — Migthy Games

Cerrar los pendientes conocidos sin reabrir lo ya publicado ni revivir el panel de administración diferido. Separar diseño, implementación, seguridad y publicación; Ale decide los diseños que pidió ver y autoriza aparte cualquier mutación en la base de producción.

## Specs

- S1 — Pedido actual (verbatim): «implementa todo amor y sube porfa a main para ya ir dejando todo listo».
- S2 — Alcance elegido (verbatim): «Todo lo pendiente conocido». La opción seleccionada incluía pendientes técnicos, Salas abiertas, ideas guardadas y pantallas de Impostor aún sin diseño aprobado.
- S3 — Subasta (verbatim): «dejame ver diseños». Mostrar los fondos existentes; no implementar un fondo hasta que Ale elija.
- S4 — Impostor (verbatim): «solo diseña y muestrame». Diseñar reparto/carta/votación/resultado y mostrarlos; no implementarlos todavía.
- S5 — Salas (verbatim): «Sí, lista global». Una sola lista mezclará salas de Impostor y Subasta, identificando claramente cada juego.
- S6 — Dominio: «Unificar en play.migthy.dev»; corrección posterior de Ale (verbatim): «me gustaria que solo funcioone play.migthy.dev para mis juegos mi cielo, por que mithy.dev si lo quiero para mi portflio». `play.migthy.dev` es el único dominio de juegos; `migthy.dev` y `www.migthy.dev` pertenecen al portafolio (sin redirecciones).
- S7 — Sistema de diseño (verbatim): «Sí, sincroniza y diseña». Actualizar `design/system.md` y `design/system.html` desde los estilos reales antes de crear los artboards de Impostor.
- S8 — Restricción previa que sigue vigente (verbatim): «No menciones nada de IA, en nignuna pantalla». Eliminar también las filtraciones de mensajes crudos del servidor que puedan volver visibles esa referencia.

## Tasks

- T1 (S3, S4, S7): sincronizar el sistema de diseño, abrir los fondos de Subasta y crear tres direcciones navegables para reparto/carta/votación/resultado de Impostor; mostrarlas sin implementarlas. Worker de diseño + revisión visual del padre.
- T2 (S1, S2, S8): corregir textos de error del servidor y filtraciones de mensajes crudos en cliente, con pruebas unitarias. Worker; riesgo de despliegue de funciones, verificación independiente.
- T3 (S1, S2): restringir el borrado de `subasta_registrations`, conservar el flujo host/jugador mediante una operación segura y actualizar cliente/pruebas. Worker + verificación independiente; alto riesgo de datos, seguridad y concurrencia. La migración en producción requiere autorización explícita aparte.
- T4 (S5): implementar la lista global de Salas abiertas a partir de `design/salas/02-mesa-global.html`, conservando la cartelera por juego y añadiendo pruebas. Worker.
- T5 (S1, S2): migrar `game.spec.mjs`, `two-impostors.spec.mjs` y `subasta-end-room.spec.mjs` al backend simulado y al flujo sin código, sin requests reales. Worker.
- T6 (S1, S2, S6): dejar `play.migthy.dev` como único dominio de juegos en la configuración disponible, retirar redirecciones y documentar que `migthy.dev` y `www.migthy.dev` pertenecen al portafolio; corregir la deriva de versión/tareas ya publicadas. Worker; riesgo de entrega/entorno, verificación independiente.
- T7 (S1–S8): integrar los commits por unidad, ejecutar todas las pruebas aplicables, revisar visualmente los diseños y reconciliar el documento/memoria. Padre.
- T8 (T2, T3): solicitar autorización explícita para aplicar la migración y desplegar las funciones; ejecutar y verificar esas mutaciones solo si Ale las autoriza. Padre; espera una decisión humana.
- T9 (S1): publicar el trabajo verificado en `main` sin desplegar cambios visuales aún no aprobados. Padre; push autorizado por S1, condicionado a no romper la compatibilidad con producción.

## Log

- L1 — Pedido original (verbatim): «implementa todo amor y sube porfa a main para ya ir dejando todo listo».
- L2 — Alcance seleccionado: «Todo lo pendiente conocido». Se descartan como requisitos nuevos el panel de administración diferido, un renombrado de Revoltijo, otra migración `is_public` y otro rediseño del ícono: ya estaban resueltos o expresamente diferidos.
- L3 — Decisiones (verbatim): Subasta, «dejame ver diseños»; Impostor, «solo diseña y muestrame»; Salas, «Sí, lista global»; Dominio, «Unificar en play.migthy.dev». Los diseños de Subasta existentes se abrieron en el canvas `design/subasta-fondo/`; todavía no hay fondo elegido ni implementación autorizada.
- L4 — Decisión (verbatim): «Sí, sincroniza y diseña». `design/system.md` estaba desactualizado respecto a `src/shared/styles/game-shell.css` y `src/styles/tailwind.css`; se autorizó sincronizarlo antes del nuevo diseño.
- L5 — Corrección de Ale (verbatim): «me gustaria que solo funcioone play.migthy.dev para mis juegos mi cielo, por que mithy.dev si lo quiero para mi portflio». Se retiraron las redirecciones en d892feb y se desvincularon migthy.dev y www.migthy.dev del proyecto Vercel migthy-games; `play.migthy.dev` queda como único dominio de juegos. Con consentimiento explícito de Ale se aplicó la migración 0026 en producción y se desplegaron start-round y subasta-catalog.

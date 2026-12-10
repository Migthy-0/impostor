# Subasta — juego real con salas e IA

## Specs
- S1: El host crea una sala con código (reusando la infra de Impostor: tabla `rooms` + Supabase Realtime); los jugadores se unen con el código. El host también juega: es un jugador más.
- S2: El host escribe el tema para la IA (ej. "Personajes de Dragon Ball"). La IA genera un catálogo de ítems con 3 niveles (populares, medios, sabotajes) — los niveles nunca se muestran a los jugadores ("no quiero que los players vean que es algo para sabotear").
- S3: La llamada a la IA va en una Supabase Edge Function; la API key de NaN jamás llega al navegador.
- S4: Reglas de la partida (todas verificadas en el demo): puja verbal cara a cara; el último en decir precio se lo queda sí o sí; $20 y 4 espacios por jugador; el registro ("¿Quién se lo quedó? ¿Por cuánto?") lo hace cualquiera y se sincroniza a todos antes del siguiente ítem; quien registra mueve el turno inicial al siguiente jugador en orden.
- S5: Cuando todos menos uno están llenos (total_de_players - 1 con 4 ítems), los ítems restantes se asignan en automático al que falta, sin costo, y la partida termina.
- S6: Al finalizar, todos ven el resumen de equipos. (UI final pendiente de rediseño — Ale quiere otra; funcionalidad primero.)
- S7: Los botones de salida (Salir, Volver al inicio) van a rutas reales del juego ahora que hay sala.

## Tasks
- T1 (S1): Reusar flujo de sala existente: crear/unirse, lobby, estado en tabla rooms. Route: inline. Commit: T1
- T2 (S2+S3): Edge Function `subasta-catalog` con prompt a NaN (deepseek-v4-flash): tema → N ítems {name, note, tier}. Route: inline. Commit: 73538e2 (T2)
- T3 (S4): Pantalla de configuración de subasta (tema + botón generar) y transición lobby → partida con catálogo. Route: inline. Commit: feat(subasta) T3-T6
- T4 (S4+S5): Estado de partida compartido en Realtime: ítem actual, turno inicial, tabla por jugador, registro sincronizado. Route: inline. Commit: feat(subasta) T3-T6
- T5 (S5+S6): Fin de partida compartido + auto-asignación ya portada del demo. Route: inline. Commit: feat(subasta) T3-T6
- T6 (S7): Rutas reales de salida. Route: inline. Commit: feat(subasta) T3-T6
- T7 (UX): Pantalla de partida: la card del ítem no debe quedar bajo el topbar fijo y el bloque card+botón+tabla debe centrarse verticalmente en el espacio libre (no amontonado arriba). Las salas 'playing'/'result' abandonadas se limpian a 1 h (antes 3 h). Route: gentle-ai-worker. Commit: T7

## Log
- L1: "el segundo juego es bastante sencillo... tengo una skill que uso en gemini web" — petición original del juego de subasta basada en la skill subasta-draft.
- L2: "el flujo es mas o menos asi, se crea una sala, se unen los players, a la IA se le manda el prompt sobre lo que debe traer, por ejemplo personajes de DBZ... 3 niveles los populares, los que pueden..." — catálogo por IA con 3 niveles.
- L3: "el host es solo host pero si puede jugar... todos los jugadores incluido el host... todos deben registrar" — host juega, registro obligatorio de todos antes del siguiente ítem.
- L4: "realmente el juego es verbal, las pujas son verbales... mama dice 1, y el siguiente en turno puede decir 2 o quedatelo" — la app no maneja pujas, solo muestra ítem y registra resultado.
- L5: "no quiero que los players vean que es algo para sabotear" — el tier nunca se muestra en la card.
- L6: "cuando total_de_players - 1 tienen 4 items, al player que le faltan se le asignan en automatico" — auto-asignación al único jugador con espacios (implementado y probado en demo).
- L7: "al finalizar quiero otra ui... pero primero funcionalidad" — pantalla final pendiente de rediseño; prioridad: salas + IA + sync.
- L8: Implementación T1-T6 completa y probada en demo (86/86 tests). Pendiente de despliegue: la Edge Function `subasta-catalog` (supabase functions deploy) y el secreto `NAN_API_KEY`; hasta entonces la generación de catálogo muestra error elegante.
- L9: Rediseño de la pantalla final: creado design/subasta-final/ con 3 direcciones (01-coleccion, 02-marcador, 03-cartas-loteria). Edge Function subasta-catalog desplegada en producción (--use-api); falta el secreto NAN_API_KEY (lo pone Ale).
- L10: Ale eligió "03 · Cartas de lotería": implementada como componente compartido components/loteria-cards.js usada por el game-over del demo y subasta-end (sala). Bonus: guard de una sola sheet a la vez.
- L11: Edge Function desplegada y NAN_API_KEY puesta por Ale. Probado EN VIVO con la API real: catálogo DBZ generado, partida jugada, auto-asignación, fin. Bugs reales arreglados: parser tolerante (prefijos numéricos, primera oración de la nota), retry ante respuestas vacías, bucle de relleno hasta 3 llamadas, y snapshot incluía nombres faltantes (el Realtime borraba los nombres).

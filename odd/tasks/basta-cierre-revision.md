# Basta: round deadline and scoring review
Branch: feat/basta-cierre-revision. Online Basta.
## Specs
S1 “la primera cambiar el boton de listo por basta” “una vez dado el boton de basta se bloquea editar, pueden volver a picar el boton de basta y pueden volver a editar” “ahora se pueden terminar sin que se haya esctrio algo o falten categorias por llenar”
S2 “cuando total-de-jugadores / 2 comienza un timer de 15s” “si amor cuando son imparers la formula seria total de jugadres entre / 2 + 1” (ceil N/2) “si amor, me gusta la idea de mantener el contador” “si amor que cierre inmediatamente cuando todos terminen”
S3 “una opcion de ocultar respuestas”
S4 “cuando el tiempo de los 15s se acaba quiero una animacion como una cortina de metal que cierre y debe tener el texto, tiempo terminado” “si verdad el efecto de la cortina con vibracion ulala mi amor” Both closures: ¡TIEMPO TERMINADO!, metallic sound, impact, vibration where supported, urgent last 5 seconds.
S5 “También quiero que el dueño de la sala, el host pueda subir o bajar puntos al final de la ronda por qué si es animales con h y alguien escribe hllegua está mal entonces un botón rápido para a esa opción que alguien puso y asignarle 50-25 o 0 directamente” Keep automatic scoring, selected value, live totals for all.
S6 “Si amor me gusta” Accepted: empty answers locked at zero, correction indicator, host confirms results to lock scores before next round.
## Tasks
T1 S1-S2 S5-S6 SQL + fake, worker, 2269f37 + 878bf00 (private REST regression fixed, verified)
T2 S1-S4 play UI, worker, 62d8fc0 (33 focused checks passed)
T3 S5-S6 results UI, worker, 9dfbe72 (10 focused checks passed)
## Log
L1 hola amor, oye vengo con ideas para el juego de basta
la primera cambiar el boton de listo por basta
1. cuando total-de-jugadores / 2 comienza un timer de 15s
2. una vez dado el boton de basta se bloquea editar, pueden volver a picar el boton de basta y pueden volver a editar
3. una opcion de ocultar respuestas
4. cuando el tiempo de los 15s se acaba quiero una animacion como una cortina de metal que cierre y debe tener el texto, tiempo terminado
5. ahora se pueden terminar sin que se haya esctrio algo o falten categorias por llenar

me explique?
L2 si amor cuando son imparers la formula seria total de jugadres entre / 2 + 1
si amor, me gusta la idea de mantener el contador
si amor que cierre inmediatamente cuando todos terminen
si verdad el efecto de la cortina con vibracion ulala mi amor
L3 También quiero que el dueño de la sala, el host pueda subir o bajar puntos al final de la ronda por qué si es animales con h y alguien escribe hllegua está mal entonces un botón rápido para a esa opción que alguien puso y asignarle 50-25 o 0 directamente
L4 Si amor me gusta
L5 Impleméntalos tú
L6 Review boundaries: 2269f37 SQL and fake, 9dfbe72 results, 62d8fc0 play (each oversized with matching tests), 878bf00 fake privacy. Local suite 793/793, build passed; independent checks 33/33. SQL static only; no deployment or physical device tests.

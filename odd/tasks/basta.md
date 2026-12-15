# Basta — hoja de respuestas local

## Specs

- S1: Se pide Nombre, Apellido, Lugar, Flor o fruto, Animal y Cosa, en ese orden exacto y con esas palabras.
- S2: Cada respuesta debe empezar con la letra de la ronda, sin distinguir mayúsculas, tildes ni espacios iniciales («Álvaro» empieza con A); si no, la fila muestra el aviso en vivo «Debe empezar con X».
- S3: BASTA solo se habilita cuando las seis categorías están llenas y todas empiezan con la letra de la ronda.
- S4: Banner «¡Alguien gritó BASTA! Te quedan 10 s» con cuenta regresiva de 10 s, y chip «N de 5 ya terminaron», como estados de UI locales.
- S5: Rebanada local de un solo dispositivo (sin Supabase, salas ni realtime); multijugador y puntaje fuera de alcance; los otros jugadores son estado simulado/estático (`?demo=1` activa el banner).

## Tasks

- [x] T1 (S1): Lógica pura `CATEGORIES` (orden y palabras exactos) y `pickLetter` desde el alfabeto español sin letras difíciles (K, W, X, Y, Ñ, Q, Z).
- [x] T2 (S2): `startsWithLetter` y `validateAnswers` (trim, mayúsculas, tildes, vacíos, letra incorrecta) con tests.
- [x] T3 (S3): `canCallBasta` solo con las seis llenas y válidas (5/6 o una con letra incorrecta lo deshabilitan) con tests.
- [x] T4 (S4): Helper de cuenta regresiva de 10 s + banner y chip como estado de UI (`?demo=1`).
- [x] T5 (S5): Pantalla local `/basta/`: hoja de papel con 6 filas e iconos, aviso en vivo, dock con BASTA y estado final «Ronda terminada» + «Otra ronda».
- [x] T6: Hub: tarjeta «Basta» en `src/pages/index.astro`, README y doc ODD.
- [x] T7: Verificación: `pnpm test`, `pnpm build`, dev server `/` y `/basta/`.

## Log

- L1: "primero para iniciar arrancamos con el basta clasico, donde se pide nombre, apellido, lugar, flor o fruto, animal y cosa, de momento arranquemos con esto baby"
- L2: "Implement the design artboard design/basta-ronda/01-hoja-de-papel.html"
- L3: Tests primero (RED: 268 pass / 1 fail por `src/basta.js` ausente) y luego GREEN: `pnpm test` 280/280; `pnpm build` 4 páginas; dev server 4399 `/basta/` 200 con título «Basta · Migthy Games» y `/` 200 con link `/basta/`; Playwright a 390×844: 6 categorías en orden, aviso «Debe empezar con X», BASTA deshabilitado con 5/6 o letra incorrecta y habilitado con 6/6, «Ronda terminada» + «Otra ronda» con letra nueva, `?demo=1` banner exacto + chip «4 de 5 ya terminaron».

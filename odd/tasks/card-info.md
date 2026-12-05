# Card info (eye button): what is this word?
Branch feature/pwa-impostor. Players who do not know a word or character open a small info sheet from the card.

## Specs
- S1: "me gustaria quitar la categoria dentro de la card, en este caso animales" — the category label is removed from the revealed card (for list and AI categories alike).
- S2: "agregar un botoncito de un ojito, el cual al darle muestra (...) una imagen y una pequeña description para aquellas personas que no sepan que cosa o personaje salio" — an eye button on the revealed card opens info with an image and a short description. Impostors have no word, so no eye.
- S3: Source: Spanish Wikipedia, free, no key, fetched from the client (CORS via `origin=*`). If a word has no article or image, the sheet says so plainly (no crash, no blank sheet).
- S4: Display: a sheet that slides up from the bottom; the card stays visible above. It closes by tapping outside, with a close button, and with Escape. Tapping the eye must NOT flip the card.
- S5: For franchise packs the search adds the franchise as context (Disney, Pixar, Bob Esponja, Dragon Ball) so "Mate" is the Cars tow truck and not the drink. List packs (animales, comida, lugares, deportes) and AI words search the word alone.

- S6: "esta imagen pues no se entiende tan bien mi amor puede ser algo mas comun en todos los personajes?" — for franchise packs (disney, pixar, bobesponja, dragonball) the sheet image must be the official character picture (fandom wiki), not a Wikipedia engraving. Description text stays from Spanish Wikipedia. If fandom has no image, fall back to the Wikipedia image.

## Tasks
- T1 (S3,S5): pure module `src/wiki-info.js` + `tests/wiki-info.test.mjs` (test first): `buildQuery(word, categoryId)`, `buildUrl(query)`, `parseInfo(json)` -> `{title, extract, image, url} | null`. Commit: feat(card) eye button, see git log
- T2 (S1,S2,S4): `src/screens/card.js` (remove category label, eye button, sheet) and styles in `src/style.css`. Commit: feat(card) eye button, see git log
- T3 (S6): `src/fandom-image.js` + `tests/fandom-image.test.mjs` + wire into `loadInfo` in `src/screens/card.js`. Commit: see git log

## Log
- L1: "ademas amor, me gustaria quitar la categoria dentro de la card, en este caso animales y agregar un botoncito de un ojito, el cual al darle muestra (aun no se en que modo/diseño) una imagen y una pequeña description para aquellas personas que no sepan que cosa o personaje salio"
- L2: user chose Wikipedia en español as source, and the bottom sheet as display.
- L3: "y por ejemplo mamita, esta imagen pues no se entiende tan bien mi amor puede ser algo mas comun en todos los personajes?" (screenshot: Capitán Garfio showed an old engraving)

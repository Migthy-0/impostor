import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const ENV_CLASS = '.' + 'en' + 'v';
const SEAL_CLASS = '.' + 'en' + 'v-seal';

test('Mansión Clue theme lives in Impostor-scoped CSS with the design motifs', () => {
  const file = 'src/games/impostor/mansion-clue.css';
  assert.ok(existsSync(new URL(file, root)), 'mansion-clue.css must exist');
  const css = read(file);
  assert.ok(css.includes('[data-game="impostor"]'), 'theme rules are scoped to the Impostor hook');
  assert.ok(css.includes('.orn'), 'gold ornament divider rule missing');
  assert.ok(css.includes('.medallion'), 'lobby medallion rule missing');
  assert.ok(css.includes(ENV_CLASS) && css.includes(SEAL_CLASS), 'envelope + wax seal rules missing');
  assert.ok(css.includes('.suspect-pip'), 'suspect-card pip rule missing');
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.doesNotMatch(css, /(^|\n)\s*\.subasta[-_\s]/, 'theme must never style Subasta');
  assert.doesNotMatch(css, /(^|\n)\s*\.basta[-_\s]/, 'theme must never style Basta');
});

test('every Impostor screen carries data-game="impostor" and shared screens keep it per game', () => {
  const config = read('src/games/impostor/screens/config.js');
  const card = read('src/games/impostor/screens/card.js');
  const vote = read('src/games/impostor/screens/vote.js');
  const countdown = read('src/games/impostor/screens/countdown.js');
  const home = read('src/shared/screens/home.js');
  for (const [name, src] of [['config', config], ['card', card], ['vote', vote], ['countdown', countdown]]) {
    assert.match(src, /data-game['"]?\s*:\s*['"]impostor['"]/, `${name} screen must expose data-game="impostor"`);
  }
  assert.match(home, /data-game/, 'shared home must expose the game hook');
  assert.match(home, /'data-game':\s*game/, 'game home sets data-game from the active game');
});

test('Mansión Clue stylesheet is loaded by the Impostor page only', () => {
  const main = read('src/games/impostor/main.js');
  assert.match(main, /mansion-clue\.css/, 'Impostor entry must import the theme');
  const subasta = read('src/games/subasta/boot.js');
  const basta = read('src/games/basta/boot.js');
  assert.doesNotMatch(subasta, /mansion-clue/, 'Subasta must not load the Impostor theme');
  assert.doesNotMatch(basta, /mansion-clue/, 'Basta must not load the Impostor theme');
});

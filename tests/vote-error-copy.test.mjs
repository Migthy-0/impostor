// The Impostor client no longer ships an in-app vote screen. This contract
// pins that the old voting UI/copy stays removed from the rendered client and
// that the shared CSS does not keep dead voting selectors around.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');

test('Impostor screens contain no voting UI, vote timer, elimination or win/lose-by-votes copy', () => {
  const files = [
    'src/games/impostor/main.js',
    'src/games/impostor/config-rules.js',
    'src/games/impostor/screens/card.js',
    'src/games/impostor/screens/config.js',
    'src/games/impostor/screens/countdown.js',
    'src/games/impostor/screens/vote.js',
  ];
  const source = files.map(read).join('\n');
  for (const legacy of [
    /Todos listos, a votar/,
    /25 s para votar/,
    /Tiempo para votar/,
    /Empate: nadie fue eliminado/,
    /Con menos de 5 jugadores/,
    /Votos recibidos/,
    /¡Escapaste!/,
    /Perdiste/,
    /Omitir voto/,
    /¿Quién es el impostor\?/,
    /cast-vote/,
    /vote_ready/,
    /Revelar impostor al expulsar/,
    /registerScreen\('vote'/,
  ]) {
    assert.doesNotMatch(source, legacy, `legacy voting code/text still present: ${legacy}`);
  }
});

test('shared and Impostor stylesheets drop the dead voting selectors while keeping shared shell styles', () => {
  const css = [
    read('src/games/impostor/partida.css'),
    read('src/games/impostor/config.css'),
    read('src/shared/styles/game-shell.css'),
  ].join('\n');
  assert.doesNotMatch(css, /\.vote-screen|\.vote-ticket|\.vote-btn|\.vote-timer|\.vote-body|\.vote-list|\.vote-error/);
  assert.match(read('src/shared/styles/game-shell.css'), /\.waiting-chip/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_PROMPT,
  VOTE_MIN,
  VOTE_MAX,
  DEFAULT_VOTE,
  promptValid,
  maxImpostors,
  tooManyImpostors,
  impostorWarning,
  clampVote,
  levelLabel,
  buildConfig,
  friendlyRoundError,
} from '../src/games/impostor/config-rules.js';

test('promptValid requires at least 3 non-space letters', () => {
  assert.equal(MIN_PROMPT, 3);
  assert.equal(promptValid(''), false);
  assert.equal(promptValid('   '), false);
  assert.equal(promptValid('ab'), false);
  assert.equal(promptValid('  ab  '), false);
  assert.equal(promptValid('abc'), true);
  assert.equal(promptValid('  abc  '), true);
  assert.equal(promptValid(null), false);
  assert.equal(promptValid(undefined), false);
});

test('maxImpostors follows the server rule and the warning only appears past it', () => {
  assert.equal(maxImpostors(3), 1);
  assert.equal(maxImpostors(4), 1);
  assert.equal(maxImpostors(5), 2);
  assert.equal(maxImpostors(6), 2);
  assert.equal(tooManyImpostors(3, 1), false);
  assert.equal(tooManyImpostors(3, 2), true);
  assert.equal(tooManyImpostors(4, 2), true);
  assert.equal(tooManyImpostors(5, 2), false);
  assert.equal(tooManyImpostors(5, 3), true);
  assert.equal(impostorWarning(3, 2), 'Con 3 jugadores caben hasta 1');
  assert.equal(impostorWarning(4, 2), 'Con 4 jugadores caben hasta 1');
  assert.equal(impostorWarning(5, 2), '');
  assert.equal(impostorWarning(5, 3), 'Con 5 jugadores caben hasta 2');
  assert.equal(impostorWarning(3, 1), '');
});

test('clampVote keeps the vote seconds inside 10..120 and defaults to 25', () => {
  assert.equal(VOTE_MIN, 10);
  assert.equal(VOTE_MAX, 120);
  assert.equal(DEFAULT_VOTE, 25);
  assert.equal(clampVote(25), 25);
  assert.equal(clampVote('30'), 30);
  assert.equal(clampVote(9), 10);
  assert.equal(clampVote(121), 120);
  assert.equal(clampVote(24.6), 25);
  assert.equal(clampVote('no'), 25);
  assert.equal(clampVote(''), 25);
  assert.equal(clampVote(undefined), 25);
});

test('levelLabel maps the three levels with easy fallback', () => {
  assert.equal(levelLabel('easy'), 'Fácil');
  assert.equal(levelLabel('medium'), 'Medio');
  assert.equal(levelLabel('hard'), 'Difícil');
  assert.equal(levelLabel('nope'), 'Fácil');
});

test('buildConfig maps the single prompt to the custom category path', () => {
  const cfg = buildConfig({
    recentWords: ['Goku'],
    prompt: '  Personajes de Dragon Ball  ',
    level: 'medium',
    impostors: 2,
    revealOnEliminate: true,
    voteSeconds: 30,
  });
  assert.deepEqual(cfg, {
    recent_words: ['Goku'],
    category: 'custom',
    impostors: 2,
    reveal_on_eliminate: true,
    vote_seconds: 30,
    custom_category: 'Personajes de Dragon Ball',
    custom_level: 'medium',
  });

  const noReveal = buildConfig({
    prompt: 'a'.repeat(80),
    level: 'weird',
    impostors: 1,
    revealOnEliminate: true,
    voteSeconds: 999,
  });
  assert.equal(noReveal.recent_words, undefined);
  assert.equal(noReveal.category, 'custom');
  assert.equal(noReveal.custom_category.length, 40);
  assert.equal(noReveal.custom_level, 'easy');
  assert.equal(noReveal.reveal_on_eliminate, false);
  assert.equal(noReveal.vote_seconds, 120);
});

test('friendlyRoundError never surfaces IA/AI copy', () => {
  const samples = [
    'La IA no está configurada en el servidor (falta GEMINI_API_KEY).',
    'La IA llegó a su límite por ahora. Intenta de nuevo o elige una categoría de la lista.',
    'La IA no respondió (error 500). Intenta de nuevo o elige una categoría de la lista.',
    'No se pudo contactar a la IA. Intenta de nuevo o elige una categoría de la lista.',
    'La IA no dio suficientes personajes válidos. Intenta de nuevo o elige una categoría de la lista.',
    'room not found',
    null,
  ];
  for (const raw of samples) {
    const msg = friendlyRoundError(raw);
    assert.ok(msg.length > 0);
    assert.doesNotMatch(msg, /\bIA\b|\bAI\b|inteligencia artificial/i, `leaked: ${msg}`);
  }
  assert.match(friendlyRoundError(samples[1]), /límite|ocupado/i);
  assert.match(friendlyRoundError(samples[2]), /generar|Intenta de nuevo/i);
});

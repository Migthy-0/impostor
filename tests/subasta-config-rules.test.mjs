import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_THEME,
  MAX_THEME,
  ERROR_COPY,
  themeValid,
  catalogCount,
  friendlyCatalogError,
} from '../src/games/subasta/config-rules.js';

test('themeValid requires at least 3 non-space letters', () => {
  assert.equal(MIN_THEME, 3);
  assert.equal(MAX_THEME, 60);
  assert.equal(themeValid(''), false);
  assert.equal(themeValid('   '), false);
  assert.equal(themeValid('ab'), false);
  assert.equal(themeValid('  ab  '), false);
  assert.equal(themeValid('abc'), true);
  assert.equal(themeValid('  abc  '), true);
  assert.equal(themeValid('Dragon Ball'), true);
  assert.equal(themeValid(null), false);
  assert.equal(themeValid(undefined), false);
});

test('catalogCount only accepts an ok response with a positive integer count', () => {
  assert.equal(catalogCount({ ok: true, count: 18 }), 18);
  assert.equal(catalogCount({ ok: true, count: '18' }), 18);
  assert.equal(catalogCount({ ok: true, count: 0 }), 0);
  assert.equal(catalogCount({ ok: true, count: -1 }), 0);
  assert.equal(catalogCount({ ok: true, count: 2.5 }), 0);
  assert.equal(catalogCount({ ok: true }), 0);
  assert.equal(catalogCount({ ok: false, count: 18 }), 0);
  assert.equal(catalogCount(null), 0);
  assert.equal(catalogCount(undefined), 0);
});

test('friendlyCatalogError maps server failures to natural Spanish without IA copy', () => {
  const samples = [
    'La IA no está configurada en el servidor (falta NAN_API_KEY).',
    'La IA llegó a su límite por ahora. Intenta de nuevo o escribe otro tema.',
    'La IA no respondió (error 500). Intenta de nuevo o escribe otro tema.',
    'No se pudo contactar a la IA. Intenta de nuevo o escribe otro tema.',
    'La IA no dio suficientes ítems; intenta de nuevo.',
    'La IA no dio un catálogo válido. Intenta de nuevo o escribe otro tema.',
    'room not found',
    'No se pudo guardar el tema',
    'No se pudo leer la sala, intenta de nuevo',
    'No se pudo armar el catálogo',
    'No se pudo entrar a la subasta',
    'Escribe un tema de al menos 3 letras.',
    'Edge Function returned a non-2xx status code',
    '',
    null,
  ];
  for (const raw of samples) {
    const msg = friendlyCatalogError(raw);
    assert.ok(typeof msg === 'string' && msg.length > 0);
    assert.doesNotMatch(msg, /\bIA\b|\bAI\b|inteligencia artificial/i, `leaked: ${msg}`);
  }
  assert.match(friendlyCatalogError(samples[1]), /ocupado/i);
  assert.match(friendlyCatalogError(samples[0]), /no está disponible/i);
  assert.match(friendlyCatalogError(samples[2]), /No se pudo armar el catálogo/i);
  assert.match(friendlyCatalogError(samples[6]), /No se pudo leer la sala/i);
  assert.match(friendlyCatalogError(samples[7]), /No se pudo guardar el tema/i);
  assert.match(friendlyCatalogError(samples[10]), /No se pudo entrar a la subasta/i);
  assert.equal(friendlyCatalogError('Escribe un tema de al menos 3 letras.'), ERROR_COPY);
});

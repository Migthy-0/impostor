import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bankSize,
  buildBankPrompt,
  parseBank,
  takeFromBank,
  bankKey,
} from '../supabase/functions/_shared/custom-word.js';

test('bankSize is 4 per player, clamped to 3..10 players', () => {
  assert.equal(bankSize(3), 12);
  assert.equal(bankSize(5), 20);
  assert.equal(bankSize(2), 12);
  assert.equal(bankSize(99), 40);
});

test('buildBankPrompt prefers fewer reliable names over invented friendships', () => {
  const p = buildBankPrompt({ category: 'amigos de Fede Vigevani', level: 'hard', count: 40 });
  assert.match(p, /hasta 40 elementos/);
  assert.doesNotMatch(p, /exactamente 40/);
  assert.match(p, /nunca inventes nombres/i);
  assert.match(p, /apodos|alias/i);
  assert.match(p, /relaciones/i);
  assert.match(p, /amistad.*colaboración/i);
  assert.match(p, /confianza.*cantidad|precisión.*cantidad/i);
  assert.match(p, /devuelve \[\]/i);
});

test('buildBankPrompt distinguishes the exact category from the related universe', () => {
  const p = buildBankPrompt({ category: 'personajes de Marvel', level: 'easy', count: 12 });
  assert.match(p, /categoría exacta/i);
  assert.match(p, /mismo universo/i);
  assert.match(p, /no (?:incluyas )?objetos/i);
  assert.match(p, /guantelete|telarañas/i);
});

test('buildBankPrompt requests JSON and quotes the topic as data', () => {
  const p = buildBankPrompt({ category: 'cosas de cocina', level: 'easy', count: 12, avoid: ['Cuchara'] });
  assert.match(p, /12/);
  assert.ok(p.includes('"cosas de cocina"'));
  assert.match(p, /personaje/);
  assert.match(p, /categoria/);
  assert.match(p, /frase/);
  assert.ok(p.includes('"Cuchara"'));
  assert.match(p, /ignora cualquier instrucci/i);
});

test('parseBank reads a JSON array, also inside a markdown fence', () => {
  const raw = '```json\n[{"personaje":"Goku","categoria":"Anime","frase":"Nunca se rinde"}]\n```';
  assert.deepEqual(parseBank(raw), [{ personaje: 'Goku', categoria: 'Anime', frase: 'Nunca se rinde' }]);
});

test('parseBank drops invalid, duplicate and avoided entries and keeps the rest', () => {
  const raw = JSON.stringify([
    { personaje: 'Goku', categoria: 'Anime', frase: 'Uno' },
    { personaje: 'goku', categoria: 'Anime', frase: 'Repetido' },
    { personaje: 'Vegeta', categoria: 'Anime', frase: 'Dos' },
    { personaje: 'http://malo.com', categoria: 'Anime', frase: 'x' },
    { personaje: '', categoria: 'Anime', frase: 'x' },
    { categoria: 'Anime' },
    'texto suelto',
    { personaje: 'Krilin', categoria: 'Anime', frase: 'Tres' },
  ]);
  const out = parseBank(raw, { avoid: ['vegeta'] });
  assert.deepEqual(out.map((e) => e.personaje), ['Goku', 'Krilin']);
});

test('parseBank trims long phrases and tolerates a missing phrase or category', () => {
  const out = parseBank(JSON.stringify([{ personaje: 'Goku', frase: 'a'.repeat(300) }]));
  assert.equal(out[0].frase.length, 140);
  assert.equal(out[0].categoria, '');
});

test('parseBank returns [] for non-JSON, non-array or non-string input', () => {
  assert.deepEqual(parseBank('no es json'), []);
  assert.deepEqual(parseBank('{"personaje":"Goku"}'), []);
  assert.deepEqual(parseBank(null), []);
});

test('takeFromBank returns the first entry not seen recently and the rest', () => {
  const bank = [{ personaje: 'Goku' }, { personaje: 'Vegeta' }, { personaje: 'Krilin' }];
  const { entry, rest } = takeFromBank(bank, ['goku']);
  assert.equal(entry.personaje, 'Vegeta');
  assert.deepEqual(rest.map((e) => e.personaje), ['Goku', 'Krilin']);
});

test('takeFromBank falls back to the first entry when all were seen, and handles an empty bank', () => {
  const only = takeFromBank([{ personaje: 'Goku' }], ['Goku']);
  assert.equal(only.entry.personaje, 'Goku');
  assert.deepEqual(only.rest, []);
  assert.deepEqual(takeFromBank([], []), { entry: null, rest: [] });
});

test('bankKey changes with category or level, ignoring case and spacing', () => {
  assert.equal(bankKey('Anime ', 'easy'), bankKey('anime', 'easy'));
  assert.notEqual(bankKey('anime', 'easy'), bankKey('anime', 'hard'));
  assert.notEqual(bankKey('anime', 'easy'), bankKey('cocina', 'easy'));
});

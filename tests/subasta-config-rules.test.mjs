import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import {
  MIN_THEME,
  MAX_THEME,
  ERROR_COPY,
  themeValid,
  catalogCount,
  friendlyCatalogError,
  LOT_KINDS,
  normalizeKind,
  catalogPayload,
  secretCountText,
} from '../src/games/subasta/config-rules.js';

// Mount the real subasta-catalog edge function offline: Deno.serve is captured
// and the Supabase client is replaced by an in-memory query stub.
const env = {};
let catalogHandler = null;
globalThis.Deno = {
  serve(fn) { catalogHandler = fn; },
  env: { get: (key) => env[key] },
};
const SUPABASE_STUB = `export function createClient() { return globalThis.__subastaAdmin; }`;
registerHooks({
  load(url, context, nextLoad) {
    if (url.includes('supabase-js')) {
      return { format: 'module', shortCircuit: true, source: SUPABASE_STUB };
    }
    return nextLoad(url, context);
  },
});
await import('../supabase/functions/subasta-catalog/index.ts');

function queryNode(result) {
  const node = {
    select() { return node; },
    update() { return node; },
    insert() { return node; },
    delete() { return node; },
    upsert() { return node; },
    eq() { return node; },
    order() { return node; },
    limit() { return node; },
    maybeSingle: async () => result,
    single: async () => result,
    then(onFulfilled, onRejected) { return Promise.resolve(result).then(onFulfilled, onRejected); },
  };
  return node;
}

function installSubastaAdmin() {
  const tables = {
    rooms: { data: { id: 'ABCD', config: { auction_theme: 'Tacos mexicanos' } }, error: null },
    players: { data: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }], error: null },
    auction_scores: { data: null, error: null },
  };
  globalThis.__subastaAdmin = {
    from(table) { return queryNode(tables[table] ?? { data: null, error: null }); },
  };
}

function invokeCatalog(body = { room_code: 'ABCD' }) {
  return catalogHandler(new Request('http://local/subasta-catalog', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));
}

function validCatalogText() {
  const items = [1, 2, 3, 4].map((i) => ({
    nombre: `Personaje ${i}`,
    nota: `Nota del personaje ${i}.`,
    puntos: { aura: 5, trayectoria: 5, utilidad: 5, quimica: 5, legado: 5 },
  }));
  return JSON.stringify(items);
}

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

test('LOT_KINDS lists the four allowed lot kinds in order', () => {
  assert.deepEqual([...LOT_KINDS], ['personajes', 'objetos', 'lugares', 'sagas']);
});

test('normalizeKind accepts only the allowed kinds and otherwise returns null', () => {
  for (const kind of LOT_KINDS) assert.equal(normalizeKind(kind), kind);
  assert.equal(normalizeKind('  Personajes '), 'personajes');
  assert.equal(normalizeKind('PERSONAJES'), 'personajes');
  assert.equal(normalizeKind('animales'), null);
  assert.equal(normalizeKind(''), null);
  assert.equal(normalizeKind('   '), null);
  assert.equal(normalizeKind(null), null);
  assert.equal(normalizeKind(undefined), null);
  assert.equal(normalizeKind(42), null);
});

test('catalogPayload includes room_code and only adds a valid kind', () => {
  assert.deepEqual(catalogPayload('ABCD'), { room_code: 'ABCD' });
  assert.deepEqual(catalogPayload('ABCD', null), { room_code: 'ABCD' });
  assert.deepEqual(catalogPayload('ABCD', undefined), { room_code: 'ABCD' });
  assert.deepEqual(catalogPayload('ABCD', 'inventado'), { room_code: 'ABCD' });
  assert.deepEqual(catalogPayload('ABCD', 'objetos'), { room_code: 'ABCD', kind: 'objetos' });
  assert.deepEqual(catalogPayload('ABCD', ' Sagas '), { room_code: 'ABCD', kind: 'sagas' });
  assert.equal('kind' in catalogPayload('ABCD', null), false);
});

test('secretCountText pluralizes the secret object count', () => {
  assert.equal(secretCountText(1), '1 objeto secreto');
  assert.equal(secretCountText(2), '2 objetos secretos');
  assert.equal(secretCountText(14), '14 objetos secretos');
  assert.equal(secretCountText(0), '0 objetos secretos');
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

test('subasta-catalog user-visible failure copy is free of IA/AI and still maps to friendly Spanish', async (t) => {
  const cases = [
    {
      name: 'missing provider key',
      env: {},
      fetchImpl: async () => { throw new Error('unexpected fetch'); },
      serverPattern: /configurad/i,
      friendlyPattern: /no está disponible/i,
    },
    {
      name: 'rate limit',
      env: { GEMINI_API_KEY: 'test-key' },
      fetchImpl: async () => ({ status: 429, ok: false }),
      serverPattern: /l[íi]mite/i,
      friendlyPattern: /ocupado/i,
    },
    {
      name: 'provider http error',
      env: { GEMINI_API_KEY: 'test-key' },
      fetchImpl: async () => ({ status: 500, ok: false }),
      serverPattern: /no respondi[óo]/i,
      friendlyPattern: /No se pudo armar el catálogo/i,
    },
    {
      name: 'network failure',
      env: { GEMINI_API_KEY: 'test-key' },
      fetchImpl: async () => { throw new Error('offline'); },
      serverPattern: /contactar/i,
      friendlyPattern: /No se pudo armar el catálogo/i,
    },
    {
      name: 'invalid catalog answer',
      env: { GEMINI_API_KEY: 'test-key' },
      fetchImpl: async () => ({
        status: 200,
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'sin json' }] } }] }),
      }),
      serverPattern: /catálogo válido/i,
      friendlyPattern: /No se pudo armar el catálogo/i,
    },
    {
      name: 'too few valid catalog items',
      env: { GEMINI_API_KEY: 'test-key' },
      fetchImpl: async () => ({
        status: 200,
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: validCatalogText() }] } }] }),
      }),
      serverPattern: /suficientes ítems/i,
      friendlyPattern: /No se pudo armar el catálogo/i,
    },
  ];

  for (const c of cases) {
    await t.test(c.name, async () => {
      for (const key of Object.keys(env)) delete env[key];
      Object.assign(env, c.env);
      installSubastaAdmin();
      globalThis.fetch = c.fetchImpl;

      const res = await invokeCatalog();
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.equal(typeof body.error, 'string');
      assert.ok(body.error.length > 0);
      assert.doesNotMatch(body.error, /\bIA\b|\bAI\b|inteligencia artificial/i, `server leaked: ${body.error}`);
      assert.match(body.error, c.serverPattern);
      const friendly = friendlyCatalogError(body.error);
      assert.doesNotMatch(friendly, /\bIA\b|\bAI\b|inteligencia artificial/i);
      assert.match(friendly, c.friendlyPattern);
    });
  }
});

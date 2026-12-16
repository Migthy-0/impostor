import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import {
  MIN_PROMPT,
  promptValid,
  maxImpostors,
  tooManyImpostors,
  impostorWarning,
  levelLabel,
  buildConfig,
  friendlyRoundError,
  configReady,
  MIN_PLAYERS,
  QUICK_THEMES,
  buildDefaultConfig,
} from '../src/games/impostor/config-rules.js';

// Mount the real start-round edge function offline: Deno.serve is captured and
// the Supabase client is replaced by an in-memory query stub.
const env = {};
let startRoundHandler = null;
globalThis.Deno = {
  serve(fn) { startRoundHandler = fn; },
  env: { get: (key) => env[key] },
};
const SUPABASE_STUB = `export function createClient() { return globalThis.__startRoundAdmin; }`;
registerHooks({
  load(url, context, nextLoad) {
    if (url.includes('supabase-js')) {
      return { format: 'module', shortCircuit: true, source: SUPABASE_STUB };
    }
    return nextLoad(url, context);
  },
});
await import('../supabase/functions/start-round/index.ts');

function queryNode(table, result, calls) {
  const node = {
    select() { return node; },
    update(payload) { calls.updates.push({ table, payload }); return node; },
    insert() { return node; },
    delete() { calls.deletes.push({ table }); return node; },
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

function installStartRoundAdmin({ config } = {}) {
  const roomConfig = config ?? {
    category: 'custom',
    impostors: 1,
    custom_category: 'animales marinos',
    custom_level: 'easy',
    recent_words: [],
  };
  const players = [
    { id: 'p1', name: 'Ana' },
    { id: 'p2', name: 'Luis' },
    { id: 'p3', name: 'Mari' },
  ];
  const tables = {
    rooms: { data: { id: 'ABCD', host_id: 'p1', config: roomConfig, state: 'lobby' }, error: null },
    players: { data: players, error: null },
    hands: { data: null, error: null },
    round_banks: { data: null, error: null },
  };
  const calls = { tables: [], updates: [], deletes: [] };
  globalThis.__startRoundAdmin = {
    from(table) {
      calls.tables.push(table);
      return queryNode(table, tables[table] ?? { data: null, error: null }, calls);
    },
  };
  return calls;
}

function invokeStartRound(body = { room_code: 'ABCD' }) {
  return startRoundHandler(new Request('http://local/start-round', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));
}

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
  });
  assert.deepEqual(cfg, {
    recent_words: ['Goku'],
    category: 'custom',
    impostors: 2,
    custom_category: 'Personajes de Dragon Ball',
    custom_level: 'medium',
  });
  const fallback = buildConfig({
    prompt: 'a'.repeat(80),
    level: 'weird',
    impostors: 1,
  });
  assert.equal(fallback.recent_words, undefined);
  assert.equal(fallback.category, 'custom');
  assert.equal(fallback.custom_category.length, 40);
  assert.equal(fallback.custom_level, 'easy');
});

test('QUICK_THEMES is the single shared chip list used by the config screen and default config', () => {
  assert.deepEqual(QUICK_THEMES, [
    'Personajes de Dragon Ball',
    'Animales',
    'Comida mexicana',
    'Superhéroes',
    'Películas de Disney',
  ]);
});

test('buildDefaultConfig fills the host last theme or the first quick chip with easy level and one impostor', () => {
  assert.deepEqual(buildDefaultConfig(), {
    category: 'custom',
    impostors: 1,
    custom_category: 'Personajes de Dragon Ball',
    custom_level: 'easy',
  });
  assert.deepEqual(
    buildDefaultConfig({ lastTheme: '  Animales  ' }).custom_category,
    'Animales',
    'a remembered theme wins over the first chip',
  );
  assert.equal(
    buildDefaultConfig({ lastTheme: 'ab' }).custom_category,
    'Personajes de Dragon Ball',
    'an invalid remembered theme falls back to the first chip',
  );
  assert.equal(buildDefaultConfig({ lastTheme: null }).custom_category, 'Personajes de Dragon Ball');
  const withContext = buildDefaultConfig({
    lastTheme: 'Animales',
    recentWords: ['Goku'],
    game: 'impostor',
  });
  assert.deepEqual(withContext, {
    game: 'impostor',
    recent_words: ['Goku'],
    category: 'custom',
    impostors: 1,
    custom_category: 'Animales',
    custom_level: 'easy',
  });
  assert.equal(configReady(buildDefaultConfig(), 4), true, 'the default config makes a room ready by default');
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

test('start-round user-visible failure copy is free of IA/AI and still maps to friendly Spanish', async (t) => {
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
      friendlyPattern: /No se pudo generar la palabra/i,
    },
    {
      name: 'network failure',
      env: { GEMINI_API_KEY: 'test-key' },
      fetchImpl: async () => { throw new Error('offline'); },
      serverPattern: /contactar/i,
      friendlyPattern: /No se pudo generar la palabra/i,
    },
    {
      name: 'too few valid characters',
      env: { GEMINI_API_KEY: 'test-key' },
      fetchImpl: async () => ({
        status: 200,
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'sin json' }] } }] }),
      }),
      serverPattern: /suficientes/i,
      friendlyPattern: /No se pudo generar la palabra/i,
    },
  ];

  for (const c of cases) {
    await t.test(c.name, async () => {
      for (const key of Object.keys(env)) delete env[key];
      Object.assign(env, c.env);
      installStartRoundAdmin();
      globalThis.fetch = c.fetchImpl;

      const res = await invokeStartRound();
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.equal(typeof body.error, 'string');
      assert.ok(body.error.length > 0);
      assert.doesNotMatch(body.error, /\bIA\b|\bAI\b|inteligencia artificial/i, `server leaked: ${body.error}`);
      assert.match(body.error, c.serverPattern);
      const friendly = friendlyRoundError(body.error);
      assert.doesNotMatch(friendly, /\bIA\b|\bAI\b|inteligencia artificial/i);
      assert.match(friendly, c.friendlyPattern);
    });
  }
});

test('start-round begins a clean round without touching votes or ready_at and resets dead config keys', async () => {
  for (const key of Object.keys(env)) delete env[key];
  const calls = installStartRoundAdmin({
    config: { category: 'comida', impostors: 1, recent_words: [] },
  });
  globalThis.fetch = async () => { throw new Error('unexpected fetch'); };

  const res = await invokeStartRound();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(calls.tables.includes('votes'), false, 'start-round must not query votes');
  assert.equal(calls.deletes.some((d) => d.table === 'votes'), false, 'start-round must not delete votes');
  assert.equal(calls.updates.some((u) => u.table === 'players'), false, 'start-round must not reset ready_at');
  const roomUpdate = calls.updates.find((u) => u.table === 'rooms');
  assert.ok(roomUpdate, 'start-round must update the room');
  assert.deepEqual(roomUpdate.payload.config, {
    category: 'comida',
    impostors: 1,
    recent_words: [],
    result: null,
  });
});

test('start-round keeps its existing validation message for a short custom category', async () => {
  for (const key of Object.keys(env)) delete env[key];
  installStartRoundAdmin({
    config: {
      category: 'custom',
      impostors: 1,
      custom_category: 'a',
      custom_level: 'easy',
      recent_words: [],
    },
  });
  globalThis.fetch = async () => { throw new Error('unexpected fetch'); };

  const res = await invokeStartRound();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    ok: false,
    error: 'Escribe una categoría de al menos 2 letras.',
  });
});

test('configReady reuses promptValid and tooManyImpostors for the saved room config', () => {
  assert.equal(MIN_PLAYERS, 3);
  assert.equal(configReady(null, 4), false);
  assert.equal(configReady({}, 4), false);
  assert.equal(configReady({ custom_category: '  ab  ', impostors: 1 }, 4), false);
  assert.equal(configReady({ custom_category: 'Animales', impostors: 1 }, 4), true);
  assert.equal(configReady({ custom_category: 'Animales' }, 4), true, 'missing impostors defaults to 1');
  assert.equal(
    configReady({ custom_category: 'Animales', impostors: 2 }, 3),
    false,
    'too many impostors for the current players blocks readiness',
  );
  assert.equal(configReady({ custom_category: 'Animales', impostors: 2 }, 5), true);
});

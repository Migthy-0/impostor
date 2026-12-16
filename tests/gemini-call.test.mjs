import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  geminiGenerateContent,
  resolveGeminiModels,
  DEFAULT_PRIMARY_MODEL,
  DEFAULT_FALLBACK_MODEL,
  OVERALL_DEADLINE_MS,
} from '../supabase/functions/_shared/gemini-call.js';

const KEY = 'AIzaSy-test-secret-key-never-leak';

function okResponse(text = 'hola') {
  return {
    status: 200,
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
  };
}

function errorResponse(status) {
  return { status, ok: false, json: async () => ({ error: { message: 'nope' } }) };
}

function createFakeClock() {
  let time = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => time,
    setTimeout(fn, ms) {
      const id = nextId++;
      timers.set(id, { at: time + ms, fn });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    async advance(ms) {
      const target = time + ms;
      await flush();
      for (;;) {
        let next = null;
        for (const [id, timer] of timers) {
          if (timer.at > target) continue;
          if (!next || timer.at < next.at) next = { id, at: timer.at, fn: timer.fn };
        }
        if (!next) break;
        timers.delete(next.id);
        time = next.at;
        next.fn();
        await flush();
      }
      time = target;
      await flush();
    },
  };
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

test('resolveGeminiModels uses env overrides with production defaults', () => {
  assert.deepEqual(resolveGeminiModels({}), {
    primary: DEFAULT_PRIMARY_MODEL,
    fallback: DEFAULT_FALLBACK_MODEL,
  });
  assert.equal(DEFAULT_PRIMARY_MODEL, 'gemini-3.5-flash-lite');
  assert.equal(DEFAULT_FALLBACK_MODEL, 'gemini-2.5-flash');
  assert.deepEqual(resolveGeminiModels({ GEMINI_MODEL: 'custom-a', GEMINI_FALLBACK_MODEL: 'custom-b' }), {
    primary: 'custom-a',
    fallback: 'custom-b',
  });
});

test('retries once after ~1.5s on 503 and returns the successful response', async () => {
  const calls = [];
  const sleeps = [];
  let attempt = 0;
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    attempt++;
    return attempt === 1 ? errorResponse(503) : okResponse('listo');
  };

  const res = await geminiGenerateContent({
    apiKey: KEY,
    body: { contents: [] },
    primaryModel: 'gemini-primary',
    fallbackModel: 'gemini-fallback',
    fetchImpl,
    sleep: async (ms) => { sleeps.push(ms); },
    clock: { now: () => 0 },
    logger: () => {},
  });

  assert.equal(res.ok, true);
  assert.deepEqual(res.data, { candidates: [{ content: { parts: [{ text: 'listo' }] } }] });
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/models\/gemini-primary:generateContent$/);
  assert.match(calls[1].url, /\/models\/gemini-primary:generateContent$/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], KEY);
  assert.deepEqual(sleeps, [1500]);
});

test('falls back to one attempt on the fallback model after two 503s', async () => {
  const calls = [];
  const sleeps = [];
  let attempt = 0;
  const fetchImpl = async (url) => {
    calls.push(url);
    attempt++;
    return attempt <= 2 ? errorResponse(503) : okResponse('desde respaldo');
  };

  const res = await geminiGenerateContent({
    apiKey: KEY,
    body: { contents: [] },
    primaryModel: 'gemini-primary',
    fallbackModel: 'gemini-fallback',
    fetchImpl,
    sleep: async (ms) => { sleeps.push(ms); },
    clock: { now: () => 0 },
    logger: () => {},
  });

  assert.equal(res.ok, true);
  assert.equal(res.model, 'gemini-fallback');
  assert.equal(calls.length, 3);
  assert.match(calls[0], /\/models\/gemini-primary:generateContent$/);
  assert.match(calls[1], /\/models\/gemini-primary:generateContent$/);
  assert.match(calls[2], /\/models\/gemini-fallback:generateContent$/);
  assert.deepEqual(sleeps, [1500]);
});

test('returns a friendly Google-busy failure when every attempt fails with 5xx', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return errorResponse(503);
  };

  const res = await geminiGenerateContent({
    apiKey: KEY,
    body: { contents: [] },
    primaryModel: 'gemini-primary',
    fallbackModel: 'gemini-fallback',
    fetchImpl,
    sleep: async () => {},
    clock: { now: () => 0 },
    logger: () => {},
  });

  assert.equal(res.ok, false);
  assert.equal(res.status, 503);
  assert.equal(calls.length, 3, 'primary retry + one fallback attempt');
  assert.match(res.message, /Google/i);
  assert.match(res.message, /ocupad/i);
  assert.match(res.message, /minuto/i);
  assert.doesNotMatch(res.message, /\bIA\b|\bAI\b|inteligencia artificial/i);
  assert.ok(!res.message.includes(KEY));
});

test('does not retry 429 and keeps the rate-limit copy', async () => {
  const calls = [];
  const sleeps = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return errorResponse(429);
  };

  const res = await geminiGenerateContent({
    apiKey: KEY,
    body: { contents: [] },
    primaryModel: 'gemini-primary',
    fallbackModel: 'gemini-fallback',
    fetchImpl,
    sleep: async (ms) => { sleeps.push(ms); },
    clock: { now: () => 0 },
    logger: () => {},
  });

  assert.equal(res.ok, false);
  assert.equal(res.reason, 'rate_limit');
  assert.equal(calls.length, 1);
  assert.deepEqual(sleeps, []);
  assert.match(res.message, /l[íi]mite/i);
  assert.doesNotMatch(res.message, /\bIA\b|\bAI\b|inteligencia artificial/i);
  assert.ok(!res.message.includes(KEY));
});

test('does not retry 400', async () => {
  const calls = [];
  const sleeps = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return errorResponse(400);
  };

  const res = await geminiGenerateContent({
    apiKey: KEY,
    body: { contents: [] },
    primaryModel: 'gemini-primary',
    fallbackModel: 'gemini-fallback',
    fetchImpl,
    sleep: async (ms) => { sleeps.push(ms); },
    clock: { now: () => 0 },
    logger: () => {},
  });

  assert.equal(res.ok, false);
  assert.equal(res.reason, 'http');
  assert.equal(res.status, 400);
  assert.equal(calls.length, 1);
  assert.deepEqual(sleeps, []);
  assert.match(res.message, /no respondi[óo]/i);
  assert.match(res.message, /error 400/i);
  assert.ok(!res.message.includes(KEY));
});

test('retries network timeouts on primary then tries the fallback model', async () => {
  const calls = [];
  const sleeps = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const err = new Error('timed out');
    err.name = 'TimeoutError';
    throw err;
  };

  const res = await geminiGenerateContent({
    apiKey: KEY,
    body: { contents: [] },
    primaryModel: 'gemini-primary',
    fallbackModel: 'gemini-fallback',
    fetchImpl,
    sleep: async (ms) => { sleeps.push(ms); },
    clock: { now: () => 0 },
    logger: () => {},
  });

  assert.equal(res.ok, false);
  assert.equal(calls.length, 3);
  assert.match(calls[2], /\/models\/gemini-fallback:generateContent$/);
  assert.deepEqual(sleeps, [1500]);
  assert.match(res.message, /contactar/i);
  assert.ok(!res.message.includes(KEY));
});

test('respects the 25s per-attempt timeout and the 55s overall deadline with a fake clock', async () => {
  const clock = createFakeClock();
  const calls = [];
  const fetchImpl = (url) => {
    calls.push(url);
    return new Promise(() => {});
  };

  const pending = geminiGenerateContent({
    apiKey: KEY,
    body: { contents: [] },
    primaryModel: 'gemini-primary',
    fallbackModel: 'gemini-fallback',
    fetchImpl,
    clock,
    logger: () => {},
  });

  await flush();
  assert.equal(calls.length, 1);

  await clock.advance(24_999);
  assert.equal(calls.length, 1, 'still waiting inside the 25s attempt timeout');

  await clock.advance(1);
  await clock.advance(1_500);
  assert.equal(calls.length, 2, 'retry on the same model after the per-attempt timeout');
  assert.match(calls[1], /\/models\/gemini-primary:generateContent$/);

  await clock.advance(25_000);
  assert.equal(calls.length, 3, 'one fallback attempt after the primary retry timed out');
  assert.match(calls[2], /\/models\/gemini-fallback:generateContent$/);

  await clock.advance(3_499);
  assert.equal(clock.now(), OVERALL_DEADLINE_MS - 1);

  await clock.advance(1);
  const res = await pending;
  assert.equal(clock.now(), OVERALL_DEADLINE_MS);
  assert.equal(calls.length, 3, 'no attempts start after the overall deadline');
  assert.equal(res.ok, false);
  assert.match(res.message, /contactar/i);
  assert.ok(!res.message.includes(KEY));
});

test('never exposes the API key in messages or logs', async () => {
  const logs = [];
  const fetchImpl = async () => {
    throw new Error(`network failed for key ${KEY}`);
  };

  const res = await geminiGenerateContent({
    apiKey: KEY,
    body: { contents: [] },
    primaryModel: 'gemini-primary',
    fallbackModel: 'gemini-fallback',
    fetchImpl,
    sleep: async () => {},
    clock: { now: () => 0 },
    logger: (line) => logs.push(String(line)),
  });

  assert.equal(res.ok, false);
  assert.ok(!JSON.stringify(res).includes(KEY));
  assert.ok(logs.length > 0);
  for (const line of logs) assert.ok(!line.includes(KEY), `log leaked key: ${line}`);
});

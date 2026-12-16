// Page lifecycle: timers, leave callbacks and realtime channels are torn down
// when the ClientRouter swaps the body. The real supabase module is loaded with
// its env strings rewritten and createClient mocked, so the channel count is
// asserted on the production freshChannel/removeAllChannels code.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

const SUPABASE_CLIENT_SRC = `
const g = () => globalThis.__lifecycleMocks;
export function createClient() {
  const channels = [];
  const client = {
    channels,
    channel(name) {
      const ch = {
        name,
        unsubscribed: 0,
        unsubscribe() {
          ch.unsubscribed += 1;
          const i = channels.indexOf(ch);
          if (i >= 0) channels.splice(i, 1);
        },
      };
      channels.push(ch);
      return ch;
    },
    getChannels() { return channels; },
    auth: { getUser: async () => ({ data: { user: null } }) },
  };
  g().client = client;
  return client;
}
`;

const SUPABASE_FILE_SRC = readFileSync(new URL('../src/shared/supabase.js', import.meta.url), 'utf8')
  .replace('import.meta.env.VITE_SUPABASE_URL', "'https://test.supabase.co'")
  .replace('import.meta.env.VITE_SUPABASE_ANON_KEY', "'test-anon-key'");

const m = { client: null };
globalThis.__lifecycleMocks = m;
globalThis.__APP_BUILD__ = 'test-build';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('/src/shared/supabase.js')) {
      return { format: 'module', shortCircuit: true, source: SUPABASE_FILE_SRC };
    }
    if (url.includes('@supabase/supabase-js')) {
      return { format: 'module', shortCircuit: true, source: SUPABASE_CLIENT_SRC };
    }
    return nextLoad(url, context);
  },
});

const {
  pageInterval,
  pageTimeout,
  clearPageTimers,
  onPageLeave,
  runPageLeave,
} = await import('../src/shared/lifecycle.js');
const { supabase, freshChannel, removeAllChannels } = await import('../src/shared/supabase.js');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

beforeEach(() => {
  removeAllChannels();
  clearPageTimers();
});

test('runPageLeave clears page intervals and timeouts so nothing fires after the swap', async () => {
  let intervalTicks = 0;
  let timeoutFired = false;
  pageInterval(() => { intervalTicks += 1; }, 5);
  pageTimeout(() => { timeoutFired = true; }, 25);

  runPageLeave();
  await sleep(60);

  assert.equal(intervalTicks, 0, 'the interval kept firing after runPageLeave');
  assert.equal(timeoutFired, false, 'the timeout fired after runPageLeave');
});

test('pageTimeout still fires normally when the page stays', async () => {
  let fired = 0;
  pageTimeout(() => { fired += 1; }, 5);
  await sleep(25);
  assert.equal(fired, 1);
});

test('runPageLeave calls removeAllChannels: every tracked channel is dropped and the count is 0', () => {
  const a = freshChannel('room:CODE');
  const b = freshChannel('result:CODE');
  assert.equal(supabase.getChannels().length, 2, 'freshChannel did not track the channels');

  runPageLeave();

  assert.equal(a.unsubscribed, 1, 'first channel was not unsubscribed on leave');
  assert.equal(b.unsubscribed, 1, 'second channel was not unsubscribed on leave');
  assert.equal(supabase.getChannels().length, 0, 'channels survived the page swap');

  // A second leave does not touch channels already cleared.
  runPageLeave();
  assert.equal(a.unsubscribed, 1);
  assert.equal(b.unsubscribed, 1);
});

test('freshChannel keeps unique topics so a re-opened screen never reuses a closed channel', () => {
  const a = freshChannel('room:CODE');
  const b = freshChannel('room:CODE');
  assert.notEqual(a.name, b.name);
});

test('onPageLeave callbacks run once and are drained by runPageLeave', () => {
  let a = 0;
  let b = 0;
  onPageLeave(() => { a += 1; });
  onPageLeave(() => { b += 1; });

  runPageLeave();
  assert.equal(a, 1, 'first callback did not run on leave');
  assert.equal(b, 1, 'second callback did not run on leave');

  runPageLeave();
  assert.equal(a, 1, 'leave callback ran again on the next leave');
  assert.equal(b, 1, 'leave callback ran again on the next leave');
});

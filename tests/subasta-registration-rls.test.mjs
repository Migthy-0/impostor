import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Subasta host-only registration: the HOST is the auctioneer. Only the room's
 * host (rooms.host_id = auth.uid()) may insert, update or delete
 * public.subasta_registrations rows; every player of the room keeps SELECT
 * (the shared live board and realtime feed). Existing rows are never deleted.
 */

const sql = readFileSync(
  new URL('../supabase/migrations/0027_subasta_registrations_host_only.sql', import.meta.url),
  'utf8',
);
const flat = sql
  .replace(/--.*$/gm, '')
  .replace(/\s+/g, ' ')
  .toLowerCase();

const HOST_CHECK =
  /exists \( select 1 from rooms r where r\.id = subasta_registrations\.room_code and r\.host_id = auth\.uid\(\) \)/;

function policyBlock(name) {
  const start = flat.indexOf(`create policy "${name}" on subasta_registrations`);
  assert.ok(start > -1, `falta la política "${name}"`);
  const end = flat.indexOf(';', start);
  assert.ok(end > start, `la política "${name}" no termina en ;`);
  return flat.slice(start, end);
}

test('subasta_registrations keeps RLS enabled', () => {
  assert.match(
    flat,
    /alter table public\.subasta_registrations enable row level security/,
  );
});

test('every room player can still SELECT registrations (realtime board)', () => {
  const block = policyBlock('registrations readable');
  assert.match(block, /for select using \(true\)/);
  assert.equal(
    /host_id|auth\.uid\(\)/.test(block),
    false,
    'el SELECT no puede depender del host',
  );
});

test('the old own-row write policies are dropped by name', () => {
  for (const name of [
    'player writes own registration',
    'player updates own registration',
    'player clears own registration',
  ]) {
    assert.match(
      flat,
      new RegExp(`drop policy if exists "${name}" on subasta_registrations`),
      `falta el drop de "${name}"`,
    );
    assert.equal(
      flat.includes(`create policy "${name}"`),
      false,
      `la política vieja "${name}" no debe recrearse`,
    );
  }
  assert.equal(
    /with check \( auth\.uid\(\) = player_id \)/.test(flat),
    false,
    'ningún no-host puede escribir su propia fila',
  );
});

test('host-only INSERT, UPDATE and DELETE policies exist with the host check', () => {
  for (const [name, op] of [
    ['host writes registration', 'insert'],
    ['host updates registration', 'update'],
    ['host deletes registration', 'delete'],
  ]) {
    assert.match(
      flat,
      new RegExp(`drop policy if exists "${name}" on subasta_registrations`),
      `"${name}" debe ser idempotente`,
    );
    const block = policyBlock(name);
    assert.match(block, new RegExp(`for ${op}`));
    assert.match(block, HOST_CHECK);
    if (op !== 'delete') {
      assert.match(block, /with check \( exists/);
    }
  }
});

test('no remaining policy lets a non-host write registrations', () => {
  const creates = [...flat.matchAll(/create policy "([^"]+)" on subasta_registrations([^;]*);/g)];
  assert.ok(creates.length > 0, 'debe haber políticas explícitas');
  for (const [, name, body] of creates) {
    if (/for select/.test(body)) continue;
    assert.match(body, HOST_CHECK, `la política "${name}" no exige ser el host`);
    assert.equal(/using \(true\)|with check \(true\)/.test(body), false);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Subasta registration deletion security (T3): migration 0026 narrows the
 * open DELETE policy to the caller's own row while they are a member of the
 * room, and exposes a single narrowly scoped security-definer RPC for the
 * host-controlled item-clear that own-row DELETE cannot express. Client
 * behavior (host clears, joiner own-row removal, failures) is exercised
 * through the mounted screen in tests/subasta-game-screen.test.mjs.
 */

const sql = readFileSync(
  new URL('../supabase/migrations/0026_subasta_registrations_delete.sql', import.meta.url),
  'utf8',
);
const flat = sql.replace(/\s+/g, ' ').toLowerCase();

test('0026 drops the open DELETE policy and scopes deletes to own rows of room members', () => {
  assert.match(
    flat,
    /drop policy if exists "registrations clearable in game" on subasta_registrations/,
  );
  assert.match(
    flat,
    /create policy "player clears own registration" on subasta_registrations for delete using \(/,
  );
  assert.equal(/for delete using ?\( ?true ?\)/.test(flat), false, 'no open DELETE policy may remain');
  assert.match(flat, /auth\.uid\(\) = player_id/);
  assert.match(flat, /from players p/);
  assert.match(flat, /p\.room_code = subasta_registrations\.room_code/);
  assert.match(flat, /p\.id = auth\.uid\(\)/);
});

test('0026 exposes only a host-scoped security-definer RPC for single-item clears', () => {
  assert.match(
    flat,
    /create or replace function public\.subasta_clear_item\(p_code text, p_item_index int\)/,
  );
  assert.match(flat, /returns void/);
  assert.match(flat, /language plpgsql/);
  assert.match(flat, /security definer/);
  assert.match(flat, /set search_path = public/);
  assert.match(flat, /me uuid := auth\.uid\(\)/);
  assert.match(flat, /if me is null then raise exception/);
  assert.match(flat, /from rooms r where r\.id = p_code and r\.host_id = me/);
  assert.match(flat, /not the host of this room/);
  assert.match(
    flat,
    /delete from public\.subasta_registrations where room_code = p_code and item_index = p_item_index/,
  );
  assert.equal(
    (flat.match(/delete from public\./g) ?? []).length,
    1,
    'the RPC must delete only from subasta_registrations',
  );
  assert.match(
    flat,
    /revoke all on function public\.subasta_clear_item\(text, int\) from public, anon, authenticated/,
  );
  assert.match(
    flat,
    /grant execute on function public\.subasta_clear_item\(text, int\) to authenticated/,
  );
});

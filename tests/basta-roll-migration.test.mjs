// Migration 0030 defines the Basta letter die protocol (S4 + S6):
// basta_roll is re-rollable while the room stays in lobby and only merges the
// rolled letter/timestamp into rooms.config; basta_start is the separate
// host-only RPC that requires a rolled letter and flips the room to playing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const raw = readFileSync(new URL('supabase/migrations/0030_basta_roll.sql', root), 'utf8');
const noComments = raw.replace(/--.*$/gm, '');
const flat = noComments.replace(/\s+/g, ' ');

const ALPHABET = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';

function functionBody(name) {
  const re = new RegExp(
    `create\\s+or\\s+replace\\s+function\\s+${name}\\s*\\([\\s\\S]*?\\bas\\s+\\$\\$([\\s\\S]*?)\\$\\$`,
    'i',
  );
  const match = noComments.match(re);
  assert.ok(match, `${name} must be defined in 0030_basta_roll.sql`);
  return match[1].replace(/\s+/g, ' ');
}

test('0030_basta_roll migration documents and defines both security-definer RPCs', () => {
  assert.match(raw, /^--\s/, 'migration header comment is present');
  assert.match(raw, /basta_roll/, 'comment names basta_roll');
  assert.match(raw, /basta_start/, 'comment names basta_start');
  assert.match(raw, /host/i, 'comment explains the host-only guard');
  assert.match(raw, /lobby/i, 'comment explains the lobby-only guard');
  assert.match(flat, /create or replace function basta_roll\(p_code text\) returns text/i);
  assert.match(flat, /create or replace function basta_start\(p_code text\) returns void/i);
  for (const fn of ['basta_roll', 'basta_start']) {
    const body = functionBody(fn);
    assert.ok(body.length > 0);
  }
  const defs = noComments.match(/language\s+plpgsql\s+security\s+definer\s+set\s+search_path\s*=\s*public/gi) ?? [];
  assert.ok(defs.length >= 2, 'both RPCs are plpgsql security definer with a fixed search_path');
});

test('both RPCs enforce the app protocol gate with errcode 42501 like join_room', () => {
  const gate =
    /if not app_proto_ok\(\) then raise exception 'Hay una versión nueva del juego\. Recarga la página para entrar a la sala\.' using errcode = '42501';/i;
  assert.match(functionBody('basta_roll'), gate);
  assert.match(functionBody('basta_start'), gate);
});

test('basta_roll rejects missing rooms, non-host callers and non-lobby rooms with Spanish errors', () => {
  const body = functionBody('basta_roll');
  assert.match(body, /select \* into r from rooms where id = p_code;/i);
  assert.match(body, /if not found then raise exception 'No existe la sala'; end if;/i);
  assert.match(
    body,
    /if r\.host_id is distinct from auth\.uid\(\) then raise exception '[^']+'[^;]*; end if;/i,
    'host guard rejects null and other users (is distinct from)',
  );
  assert.match(
    body,
    /if r\.state <> 'lobby' then raise exception 'La partida ya empezó'; end if;/i,
    'only a lobby room can roll the die',
  );
});

test('basta_roll draws uniformly from the 27-letter Spanish alphabet with Ñ', () => {
  assert.equal([...ALPHABET].length, 27);
  const body = functionBody('basta_roll');
  assert.ok(body.includes(`'${ALPHABET}'`), 'SQL alphabet includes Ñ and all 27 letters');
  assert.match(body, /floor\(random\(\) \* (?:char_)?length\(/i, 'uniform random index over the alphabet length');
  assert.match(body, /substr\(/i, 'picks one letter from the alphabet');
});

test('basta_roll only merges letter and timestamp into config, keeps lobby and returns the letter', () => {
  const body = functionBody('basta_roll');
  assert.match(
    body,
    /update rooms set config = coalesce\(config, '\{\}'::jsonb\) \|\| jsonb_build_object\(/i,
    'config is merged with jsonb || and never replaced wholesale',
  );
  assert.match(body, /'basta_letter', v_letter/);
  assert.match(body, /'basta_rolled_at', now\(\)/);
  assert.match(body, /where id = p_code;/i);
  assert.match(body, /return v_letter;/);
  assert.doesNotMatch(body, /state\s*=\s*'playing'/i, 'basta_roll must not flip the room to playing');
  assert.doesNotMatch(body, /started_at\s*=\s*now\(\)/i, 'basta_roll must not set started_at');
  assert.doesNotMatch(body, /set config = jsonb_build_object\([^)]*\)\s*,/i, 'config object is not overwritten');
});

test('basta_start rejects missing rooms, non-host callers, non-lobby rooms and missing letters', () => {
  const body = functionBody('basta_start');
  assert.match(body, /select \* into r from rooms where id = p_code;/i);
  assert.match(body, /if not found then raise exception 'No existe la sala'; end if;/i);
  assert.match(
    body,
    /if r\.host_id is distinct from auth\.uid\(\) then raise exception '[^']+'[^;]*; end if;/i,
    'host guard rejects null and other users (is distinct from)',
  );
  assert.match(
    body,
    /if r\.state <> 'lobby' then raise exception 'La partida ya empezó'; end if;/i,
    'only a lobby room can be started',
  );
  assert.match(body, /v_letter := btrim\(coalesce\(r\.config->>'basta_letter', ''\)\)/i, 'start reads the trimmed rolled letter from config');
  assert.match(body, /char_length\(v_letter\)\s*<>\s*1/i, 'letter must be a single character');
  assert.match(body, /or v_letter !~ '\^\[A-ZÑ\]\$'/i, 'letter must be one Spanish uppercase letter');
  assert.match(body, /raise exception '[^']+';/i, 'missing/invalid letter raises a Spanish error');
});

test('basta_start flips the lobby room to playing with started_at now() and keeps config untouched', () => {
  const body = functionBody('basta_start');
  assert.match(body, /update rooms set state = 'playing', started_at = now\(\) where id = p_code;/i);
  assert.doesNotMatch(body, /config\s*=\s*/i, 'basta_start does not rewrite the rolled config');
});

test('both Basta RPCs are executable by authenticated only', () => {
  assert.match(flat, /grant execute on function basta_roll\(text\) to authenticated;/i);
  assert.match(flat, /grant execute on function basta_start\(text\) to authenticated;/i);
});

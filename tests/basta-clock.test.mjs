// Migration 0034 adds the server clock sample to basta_progress (S1) while
// preserving the 0033 guards, grants and expiry semantics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const raw = readFileSync(new URL('supabase/migrations/0034_basta_clock.sql', root), 'utf8');
const noComments = raw.replace(/--.*$/gm, '');
const flat = noComments.replace(/\s+/g, ' ');

function functionBody(name) {
  const re = new RegExp(
    `create\\s+or\\s+replace\\s+function\\s+(?:public\\.)?${name}\\s*\\([\\s\\S]*?\\bas\\s+\\$\\$([\\s\\S]*?)\\$\\$`,
    'i',
  );
  const match = noComments.match(re);
  assert.ok(match, `${name} must be defined in 0034_basta_clock.sql`);
  return match[1].replace(/\s+/g, ' ');
}

test('0034_basta_clock replaces basta_progress with the same guards, grants and expiry plus server_now', () => {
  assert.match(raw, /^--\s/, 'migration header comment is present');
  assert.match(raw, /server_now/i, 'comment names server_now');
  assert.match(flat, /drop function if exists public\.basta_progress\(text\);/i, 'return type change drops the old function first');
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_progress\s*\(\s*p_code text\s*\)\s*returns table\s*\(\s*player_id uuid, finished boolean, server_now timestamptz\s*\)\s*language plpgsql\s+security definer\s+set search_path = public/i,
  );
  assert.match(flat, /grant execute on function (?:public\.)?basta_progress\(text\) to authenticated;/i);
  const body = functionBody('basta_progress');
  assert.match(body, /select \* into r from rooms where id = p_code for update;/i, 'locks the room row first');
  const lockAt = body.search(/for update;/i);
  const sampleAt = body.search(/v_server_now\s*:=\s*clock_timestamp\(\);/i);
  assert.ok(sampleAt > lockAt, 'clock_timestamp() is sampled after the room lock');
  assert.equal((body.match(/clock_timestamp\(\)/gi) ?? []).length, 1, 'server_now is sampled once per call');
  assert.match(body, /'basta_deadline'/i, 'reads the shared deadline');
  assert.match(body, /v_deadline_text::timestamptz <= v_server_now/i, 'expires against the sampled server clock');
  assert.match(body, /update rooms set state = 'result' where id = p_code and state = 'playing'/i);
  assert.match(body, /r\.state in \('playing', 'result'\)/i);
  assert.match(body, /left join basta_answers a/i);
  assert.match(body, /a\.finished_at is not null/i);
  assert.match(body, /v_server_now as server_now/i, 'returns the sampled timestamp on every row');
  assert.doesNotMatch(body, /a\.answers/i, 'never exposes answer text');
  assert.doesNotMatch(body, /app_proto_ok\(\)/i, 'keeps 0033 guards unchanged (no new gate)');
});

// Migration 0033 defines the Basta round closing and score review contract
// (S1, S2, S5, S6): sticky basta mark with explicit unfinish, shared 15s
// deadline enforced under room lock, host score corrections with corrected
// indicator, confirmation gate and next-round cleanup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const raw = readFileSync(new URL('supabase/migrations/0033_basta_review.sql', root), 'utf8');
const noComments = raw.replace(/--.*$/gm, '');
const flat = noComments.replace(/\s+/g, ' ');

function functionBody(name) {
  const re = new RegExp(
    `create\\s+or\\s+replace\\s+function\\s+(?:public\\.)?${name}\\s*\\([\\s\\S]*?\\bas\\s+\\$\\$([\\s\\S]*?)\\$\\$`,
    'i',
  );
  const match = noComments.match(re);
  assert.ok(match, `${name} must be defined in 0033_basta_review.sql`);
  return match[1].replace(/\s+/g, ' ');
}

const GATE =
  /if not app_proto_ok\(\) then raise exception 'Hay una versión nueva del juego\. Recarga la página para entrar a la sala\.' using errcode = '42501';/i;

test('0033_basta_review documents and defines the review RPCs and private override table', () => {
  assert.match(raw, /^--\s/, 'migration header comment is present');
  for (const name of [
    'basta_answer', 'basta_unfinish', 'basta_progress', 'basta_scores',
    'basta_set_score', 'basta_confirm_scores', 'basta_next_round',
    'basta_deadline', 'basta_confirmed', 'corrected',
  ]) {
    assert.match(raw, new RegExp(name), `comment names ${name}`);
  }
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_answer\s*\(\s*p_code text, p_answers jsonb, p_finished boolean default false\s*\)\s*returns void/i,
  );
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_unfinish\s*\(\s*p_code text\s*\)\s*returns void/i,
  );
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_progress\s*\(\s*p_code text\s*\)\s*returns table\s*\(\s*player_id uuid, finished boolean\s*\)/i,
  );
  assert.match(
    flat,
    /drop function if exists public\.basta_scores\(text\);/i,
  );
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_scores\s*\(\s*p_code text\s*\)\s*returns table\s*\(\s*player_id uuid, name text, category text, answer text, points int, corrected boolean\s*\)/i,
  );
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_set_score\s*\(\s*p_code text, p_player uuid, p_category text, p_points int\s*\)\s*returns void/i,
  );
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_confirm_scores\s*\(\s*p_code text\s*\)\s*returns void/i,
  );
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_next_round\s*\(\s*p_code text\s*\)\s*returns void/i,
  );
  assert.match(
    flat,
    /create table if not exists public\.basta_score_overrides\s*\(\s*room_code text not null references rooms\s*\(id\) on delete cascade,\s*player_id uuid not null,\s*category text not null,\s*points int not null,\s*updated_at timestamptz not null default now\(\),\s*primary key\s*\(\s*room_code, player_id, category\s*\)\s*\)/i,
  );
  assert.match(flat, /alter table public\.basta_score_overrides enable row level security/i);
  assert.match(flat, /revoke all on public\.basta_score_overrides from anon, authenticated/i);
  assert.match(flat, /grant all on public\.basta_score_overrides to service_role/i);
  for (const fn of [
    'basta_answer(text, jsonb, boolean)',
    'basta_unfinish(text)',
    'basta_progress(text)',
    'basta_scores(text)',
    'basta_set_score(text, uuid, text, int)',
    'basta_confirm_scores(text)',
    'basta_next_round(text)',
  ]) {
    assert.match(
      flat,
      new RegExp(`grant execute on function (?:public\\.)?${fn.replace(/[()]/g, (c) => `\\${c}`).replace(/, /g, ', ')} to authenticated;`, 'i'),
      `grant execute for ${fn}`,
    );
  }
  const definers = noComments.match(/language\s+plpgsql\s+security\s+definer\s+set\s+search_path\s*=\s*public/gi) ?? [];
  assert.ok(definers.length >= 6, 'all plpgsql review RPCs are security definer with fixed search_path');
});

test('basta_answer locks the room, rejects expired rounds and locked autosaves, and starts the deadline at ceil(N/2)', () => {
  const body = functionBody('basta_answer');
  assert.match(body, GATE);
  assert.match(body, /select \* into r from rooms where id = p_code for update;/i, 'locks the room row');
  assert.match(body, /'basta_deadline'/i, 'reads the shared deadline');
  assert.match(body, /raise exception '[^']+'[^;]*;/i, 'rejects late writes with an error');
  assert.match(body, /finished_at is not null/i, 'detects an already marked sheet');
  assert.match(body, /coalesce\(p_finished, false\)/i, 'detects autosave');
  assert.match(body, /raise exception '[^']+'[^;]*;/i, 'rejects autosave while marked');
  assert.match(body, /count\(\*\)/i, 'counts room players');
  assert.match(body, /\+ 1\)\s*\/\s*2|ceil/i, 'uses ceil(N/2) threshold');
  assert.match(body, /interval '15 seconds'/i, 'starts a 15 second timer');
  assert.match(body, /'basta_deadline'/i);
  assert.match(body, /jsonb_build_object\(/i, 'merges deadline into config without replacing it');
  assert.match(body, /update rooms set state = 'result'/i, 'closes immediately when all finish');
});

test('basta_unfinish unlocks only the caller sheet, keeps answers and respects deadline/state', () => {
  const body = functionBody('basta_unfinish');
  assert.match(body, GATE);
  assert.match(body, /select \* into r from rooms where id = p_code for update;/i);
  assert.match(body, /if not found then raise exception 'No existe la sala'; end if;/i);
  assert.match(body, /if r\.state <> 'playing' then raise exception '[^']+'; end if;/i);
  assert.match(body, /from players p where p\.room_code = p_code and p\.id = auth\.uid\(\)/i);
  assert.match(body, /basta_deadline/i);
  assert.match(body, /update basta_answers\s+set finished_at = null/i);
  assert.match(body, /where room_code = p_code and player_id = auth\.uid\(\)/i);
  assert.doesNotMatch(body, /set\s+answers\s*=/i, 'unfinish retains answers');
  assert.doesNotMatch(body, /delete from basta_answers/i, 'unfinish retains rows');
});

test('basta_progress locks the room, expires the round and keeps the player_id/finished shape', () => {
  const body = functionBody('basta_progress');
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_progress\s*\(\s*p_code text\s*\)\s*returns table\s*\(\s*player_id uuid, finished boolean\s*\)\s*language plpgsql/i,
  );
  assert.match(body, /select \* into r from rooms where id = p_code for update;/i, 'locks the room row');
  assert.match(body, /basta_deadline/i);
  assert.match(body, /update rooms set state = 'result'/i, 'expires playing to result');
  assert.match(body, /return query select/i);
  assert.match(body, /a\.finished_at is not null/i);
  assert.match(body, /r\.state in \('playing', 'result'\)/i);
  assert.doesNotMatch(body, /a\.answers/i, 'never exposes answer text');
});

test('basta_scores adds corrected and applies overrides while keeping empty answers at zero', () => {
  const body = functionBody('basta_scores');
  assert.match(flat, /returns table\s*\([^)]*points int,\s*corrected boolean\s*\)/i);
  assert.match(body, /basta_score_overrides/i, 'reads host corrections');
  assert.match(body, /as corrected/i, 'returns the corrected flag');
  assert.match(body, /btrim\([^)]*answer[^)]*\)\s*=\s*''/i, 'empty answers remain zero');
  assert.match(body, /coalesce\(/i, 'uses a fallback expression');
  assert.match(body, /o\.points/i, 'override points replace automatic points');
  assert.match(body, /where v\.valid/i, 'automatic duplicate counting ignores invalid answers');
});

test('basta_set_score enforces host/result/confirmed/player/category/points/empty guards and locks the room', () => {
  const body = functionBody('basta_set_score');
  assert.match(body, GATE);
  assert.match(body, /select \* into r from rooms where id = p_code for update;/i);
  assert.match(body, /if not found then raise exception 'No existe la sala'; end if;/i);
  assert.match(body, /r\.host_id is distinct from auth\.uid\(\)/i, 'host only');
  assert.match(body, /r\.state <> 'result'/i, 'result only');
  assert.match(body, /basta_confirmed/i, 'rejects changes after confirmation');
  assert.match(body, /from players p\s+where p\.room_code = p_code and p\.id = p_player/i, 'player belongs to room');
  assert.match(body, /basta_categories/i, 'category belongs to round config');
  assert.match(body, /p_points\s+(?:is null or\s+)?not in\s*\(\s*0,\s*25,\s*50\s*\)/i, 'only 0/25/50 points');
  assert.match(body, /btrim\(/i, 'checks the answer is not empty');
  assert.match(body, /insert into basta_score_overrides/i);
  assert.match(body, /on conflict \(room_code, player_id, category\) do update/i);
});

test('basta_confirm_scores is host-only on result and merges basta_confirmed into config', () => {
  const body = functionBody('basta_confirm_scores');
  assert.match(body, GATE);
  assert.match(body, /select \* into r from rooms where id = p_code for update;/i);
  assert.match(body, /r\.host_id is distinct from auth\.uid\(\)/i, 'host only');
  assert.match(body, /r\.state <> 'result'/i, 'result only');
  assert.match(body, /jsonb_build_object\(\s*'basta_confirmed',\s*true\s*\)/i);
  assert.match(body, /config = coalesce\(config, '\{\}'::jsonb\)\s*\|\|/i, 'merges config');
});

test('basta_next_round requires basta_confirmed, clears the round keys and deletes answers and overrides', () => {
  const body = functionBody('basta_next_round');
  assert.match(body, GATE);
  assert.match(body, /select \* into r from rooms where id = p_code for update;/i);
  assert.match(body, /r\.host_id is distinct from auth\.uid\(\)/i);
  assert.match(body, /r\.state <> 'result'/i);
  assert.match(body, /basta_confirmed/i);
  assert.match(body, /raise exception '[^']*confirm[^']*';/i, 'rejects unconfirmed results');
  assert.match(
    body,
    /config = coalesce\(config, '\{\}'::jsonb\) - 'basta_letter' - 'basta_rolled_at' - 'basta_deadline' - 'basta_confirmed'/i,
  );
  assert.match(body, /delete from basta_answers where room_code = p_code;/i);
  assert.match(body, /delete from basta_score_overrides where room_code = p_code;/i);
});

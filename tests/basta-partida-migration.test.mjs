// Migration 0031 defines the Basta round contract (S2 + S4 + S5):
// basta_start validates the rolled letter, mode and shared categories;
// basta_answers is a private table written only through basta_answer;
// basta_progress exposes who finished without answers; basta_scores pays
// 50 unique / 25 shared valid words only on the result screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const raw = readFileSync(new URL('supabase/migrations/0031_basta_round.sql', root), 'utf8');
const noComments = raw.replace(/--.*$/gm, '');
const flat = noComments.replace(/\s+/g, ' ');

function functionBody(name) {
  const re = new RegExp(
    `create\\s+or\\s+replace\\s+function\\s+(?:public\\.)?${name}\\s*\\([\\s\\S]*?\\bas\\s+\\$\\$([\\s\\S]*?)\\$\\$`,
    'i',
  );
  const match = noComments.match(re);
  assert.ok(match, `${name} must be defined in 0031_basta_round.sql`);
  return match[1].replace(/\s+/g, ' ');
}

const GATE =
  /if not app_proto_ok\(\) then raise exception 'Hay una versión nueva del juego\. Recarga la página para entrar a la sala\.' using errcode = '42501';/i;

test('0031_basta_round documents and defines the Basta round contract', () => {
  assert.match(raw, /^--\s/, 'migration header comment is present');
  for (const name of [
    'basta_start',
    'basta_answers',
    'basta_answer',
    'basta_progress',
    'basta_scores',
  ]) {
    assert.match(raw, new RegExp(name), `comment names ${name}`);
  }
  assert.match(flat, /create or replace function (?:public\.)?basta_start\s*\(\s*p_code text\s*\)\s*returns void/i);
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_answer\s*\(\s*p_code text, p_answers jsonb, p_finished boolean default false\s*\)\s*returns void/i,
  );
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_progress\s*\(\s*p_code text\s*\)\s*returns table\s*\(\s*player_id uuid, finished boolean\s*\)/i,
  );
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_scores\s*\(\s*p_code text\s*\)\s*returns table\s*\(\s*player_id uuid, name text, category text, answer text, points int\s*\)/i,
  );
  for (const fn of ['basta_start', 'basta_answer', 'basta_progress', 'basta_scores']) {
    const body = functionBody(fn);
    assert.ok(body.length > 0, `${fn} has a body`);
  }
  const definers = noComments.match(
    /security\s+definer\s+set\s+search_path\s*=\s*public/gi,
  ) ?? [];
  assert.ok(definers.length >= 4, 'all four RPCs are security definer with a fixed search_path');
  const plpgsqlDefiners = noComments.match(
    /language\s+plpgsql\s+security\s+definer\s+set\s+search_path\s*=\s*public/gi,
  ) ?? [];
  assert.ok(plpgsqlDefiners.length >= 2, 'plpgsql RPCs are security definer with a fixed search_path');
});

test('basta_start gates, validates host/lobby/letter/mode/categories and flips to playing', () => {
  const body = functionBody('basta_start');
  assert.match(body, GATE, 'same app protocol gate errcode 42501 as join_room');
  assert.match(body, /select \* into r from rooms where id = p_code;/i);
  assert.match(body, /if not found then raise exception 'No existe la sala'; end if;/i);
  assert.match(
    body,
    /if r\.host_id is distinct from auth\.uid\(\) then raise exception '[^']+'[^;]*; end if;/i,
    'host guard rejects null and other users',
  );
  assert.match(body, /if r\.state <> 'lobby' then raise exception 'La partida ya empezó'; end if;/i);
  assert.match(body, /v_letter := btrim\(coalesce\(r\.config->>'basta_letter', ''\)\)/i);
  assert.match(body, /char_length\(v_letter\)\s*<>\s*1/i);
  assert.match(body, /or v_letter !~ '\^\[A-ZÑ\]\$'/i);

  assert.match(body, /basta_mode/i, 'reads basta_mode from config');
  assert.match(body, /'trad'/i, 'defaults to trad');
  assert.match(body, /'revoltijo'/i, 'knows revoltijo');
  assert.match(body, /when v_mode = 'revoltijo' then 10 else 6/i, '6 trad / 10 revoltijo count');
  assert.match(body, /jsonb_typeof\(v_categories\)\s*<>\s*'array'/i, 'requires a JSON array');
  assert.match(body, /jsonb_array_elements\(v_categories\)/i, 'walks the category entries');
  assert.match(body, /jsonb_typeof\(elem\)\s*<>\s*'string'/i, 'entries must be strings');
  assert.match(body, /btrim\(elem #>> '\{\}'\)\s*=\s*''/i, 'entries must be non-empty');
  assert.match(body, /count\(distinct/i, 'entries must be distinct');
  assert.match(body, /raise exception '[^']+';/i, 'invalid categories raise a Spanish error');

  assert.match(body, /update rooms set state = 'playing', started_at = now\(\) where id = p_code;/i);
  assert.doesNotMatch(body, /config\s*=\s*/i, 'basta_start never rewrites config');
  assert.match(flat, /grant execute on function (?:public\.)?basta_start\(text\) to authenticated;/i);
});

test('PL/pgSQL IF/WHILE conditions keep CASE expressions parenthesized', () => {
  const sql = ['basta_start', 'basta_answer']
    .map(functionBody)
    .join('\n')
    .replace(/\bend\s+if\b/gi, '');
  let guarded = 0;
  for (const match of sql.matchAll(/\b(?:if|elsif|while)\b/gi)) {
    let depth = 0;
    let hasCase = false;
    let bareCase = false;
    let i = match.index + match[0].length;
    for (; i < sql.length; i += 1) {
      const ch = sql[i];
      if (ch === '(') {
        depth += 1;
        continue;
      }
      if (ch === ')') {
        depth = Math.max(0, depth - 1);
        continue;
      }
      const rest = sql.slice(i);
      if (/^case\b/i.test(rest)) {
        hasCase = true;
        if (depth === 0) bareCase = true;
      }
      if (depth === 0 && /^(?:then|loop)\b/i.test(rest)) break;
    }
    if (!hasCase) continue;
    guarded += 1;
    assert.equal(
      bareCase,
      false,
      `CASE inside an IF/WHILE condition must be parenthesized: ${sql
        .slice(match.index, i + 4)
        .replace(/\s+/g, ' ')}`,
    );
  }
  assert.ok(guarded >= 1, 'the category-count CASE condition is covered');
  assert.match(
    functionBody('basta_start'),
    /<>\s*\(case when v_mode = 'revoltijo' then 10 else 6 end\)\s*then/i,
    'the category-count CASE comparison is parenthesized',
  );
  assert.doesNotMatch(
    flat,
    /\bif\b[^;]*<>\s*case\s+when\b/i,
    'a bare CASE directly after <> inside an IF condition is rejected',
  );
});

test('basta_answers is private, cascades with the room and has the exact columns', () => {
  assert.match(
    flat,
    /create table if not exists public\.basta_answers\s*\(\s*room_code text not null references rooms\s*\(id\) on delete cascade,\s*player_id uuid not null,\s*answers jsonb not null default '\{\}'::jsonb,\s*finished_at timestamptz,\s*updated_at timestamptz not null default now\(\),\s*primary key\s*\(\s*room_code, player_id\s*\)\s*\)/i,
  );
  assert.match(flat, /alter table public\.basta_answers enable row level security/i);
  assert.ok(!/create\s+policy/i.test(flat), 'no client policies on basta_answers');
  assert.match(flat, /revoke all on public\.basta_answers from anon, authenticated/i);
  assert.match(flat, /grant all on public\.basta_answers to service_role/i);
});

test('basta_answer enforces gate/room/playing/player guards with calm Spanish errors', () => {
  const body = functionBody('basta_answer');
  assert.match(body, GATE, 'same app protocol gate errcode 42501 as join_room');
  assert.match(body, /select \* into r from rooms where id = p_code;/i);
  assert.match(body, /if not found then raise exception 'No existe la sala'; end if;/i);
  assert.match(
    body,
    /if r\.state <> 'playing' then raise exception '[^']+'; end if;/i,
    'only a playing room accepts answers',
  );
  assert.match(
    body,
    /if not exists\s*\(\s*select 1 from players p where p\.room_code = p_code and p\.id = auth\.uid\(\)\s*\) then raise exception '[^']+'; end if;/i,
    'only a player of the room may answer',
  );
  assert.match(flat, /grant execute on function (?:public\.)?basta_answer\(text, jsonb, boolean\) to authenticated;/i);
});

test('basta_answer sanitizes answers, upserts own row and keeps finished_at sticky', () => {
  const body = functionBody('basta_answer');
  assert.match(body, /v_categories := r\.config->'basta_categories'/i, 'reads allowed categories from config');
  assert.match(body, /jsonb_each\(p_answers\)/i, 'iterates the submitted answers');
  assert.match(body, /v_categories \? v_key/i, 'drops keys outside the round categories');
  assert.match(body, /jsonb_typeof\(v_value\)\s*=\s*'string'/i, 'only strings keep their text');
  assert.match(body, /else '' end/i, 'non-string values become empty text');
  assert.match(body, /btrim\(v_value #>> '\{\}'\)/i, 'string answers are trimmed');
  assert.match(body, /left\(v_text, 60\)/i, 'answers are capped at 60 characters');
  assert.match(body, /insert into basta_answers \(room_code, player_id, answers, finished_at, updated_at\)/i);
  assert.match(body, /on conflict \(room_code, player_id\) do update/i, 'upserts the caller row');
  assert.match(body, /set answers = excluded\.answers/i);
  assert.match(body, /updated_at = now\(\)/i);
  assert.match(
    body,
    /finished_at = coalesce\(basta_answers\.finished_at, excluded\.finished_at\)/i,
    'never clears an existing finished_at',
  );
  assert.match(body, /case when coalesce\(p_finished, false\) then now\(\) end/i);
});

test('basta_answer atomically closes the room to result when every player finished', () => {
  const body = functionBody('basta_answer');
  const writeAt = body.search(/insert into basta_answers/i);
  const closeAt = body.search(/update rooms set state = 'result'/i);
  assert.ok(writeAt > -1 && closeAt > -1, 'writes the answer and closes the room');
  assert.ok(closeAt > writeAt, 'closes only after writing the caller answer');
  assert.match(
    body,
    /if not exists\s*\(\s*select 1 from players p\s+where p\.room_code = p_code\s+and not exists\s*\(\s*select 1 from basta_answers a/i,
    'only closes when no player lacks a finished answer row',
  );
  assert.match(body, /a\.finished_at is not null/i);
  assert.match(body, /where id = p_code and state = 'playing'/i);
  assert.doesNotMatch(body, /config\s*=\s*/i, 'closing the round never rewrites config');
});

test('basta_progress lists room players with finished flag only while playing or result', () => {
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_progress\s*\(\s*p_code text\s*\)\s*returns table\s*\(\s*player_id uuid, finished boolean\s*\)\s*language sql\s+stable\s+security definer\s+set search_path = public/i,
  );
  const body = functionBody('basta_progress');
  assert.match(body, /left join basta_answers a/i, 'missing answer rows still yield a row with false');
  assert.match(body, /a\.finished_at is not null/i);
  assert.match(body, /r\.state in \('playing', 'result'\)/i, 'zero rows outside playing/result');
  assert.doesNotMatch(body, /a\.answers/i, 'never exposes answer text');
  assert.match(flat, /grant execute on function (?:public\.)?basta_progress\(text\) to authenticated;/i);
});

test('basta_scores is private to room players on the result screen', () => {
  assert.match(
    flat,
    /create or replace function (?:public\.)?basta_scores\s*\(\s*p_code text\s*\)\s*returns table\s*\(\s*player_id uuid, name text, category text, answer text, points int\s*\)/i,
  );
  const body = functionBody('basta_scores');
  assert.match(body, /r\.state = 'result'/i, 'only when the room reached result');
  assert.match(body, /from players p\s+where p\.room_code = p_code\s+and p\.id = auth\.uid\(\)/i, 'only for a player of that room');
  assert.match(body, /jsonb_array_elements_text/i, 'one row per category from config');
  assert.match(body, /with ordinality/i, 'keeps category config order');
  assert.match(body, /order by/i, 'orders deterministically');
  assert.match(flat, /grant execute on function (?:public\.)?basta_scores\(text\) to authenticated;/i);
});

test('basta_scores normalizes accent/case and pays 50 unique / 25 shared / 0 invalid', () => {
  const body = functionBody('basta_scores');
  for (const group of ['áàäâ', 'éèëê', 'íìïî', 'óòöô', 'úùüû']) {
    assert.ok(body.includes(group), `normalization covers ${group}`);
  }
  assert.match(body, /ñ/i, 'normalization maps ñ to n');
  assert.match(body, /translate\(/i, 'strips accents with translate');
  assert.match(body, /lower\(/i, 'lowercases for comparison');
  assert.match(body, /btrim\(/i, 'trims before comparing');
  assert.match(body, /left\([^)]*norm_answer[^)]*,\s*1\)/i, 'validity checks the first character');
  assert.match(body, /when not v\.valid then 0/i, 'invalid or empty answers score 0');
  assert.match(body, />= 2 then 25/i, 'normalized duplicates shared by 2+ score 25');
  assert.match(body, /else 50/i, 'unique valid answers score 50');
  assert.match(body, /where v\.valid/i, 'duplicate counting ignores invalid answers');
  assert.match(body, /group by v\.category, v\.norm_answer/i, 'duplicate counting is per category');
});

// Migration 0032 defines the «Jugar otra ronda» reset (S9): the host sends a
// result room back to the waiting lobby with the same players, clearing the
// rolled letter/timestamp and the private answer sheets while keeping the
// chosen mode and categories.
const raw32 = readFileSync(new URL('supabase/migrations/0032_basta_next_round.sql', root), 'utf8');
const noComments32 = raw32.replace(/--.*$/gm, '');
const flat32 = noComments32.replace(/\s+/g, ' ');

function functionBody32(name) {
  const re = new RegExp(
    `create\\s+or\\s+replace\\s+function\\s+(?:public\\.)?${name}\\s*\\([\\s\\S]*?\\bas\\s+\\$\\$([\\s\\S]*?)\\$\\$`,
    'i',
  );
  const match = noComments32.match(re);
  assert.ok(match, `${name} must be defined in 0032_basta_next_round.sql`);
  return match[1].replace(/\s+/g, ' ');
}

test('0032_basta_next_round documents and defines the next-round reset RPC', () => {
  assert.match(raw32, /^--\s/, 'migration header comment is present');
  assert.match(raw32, /basta_next_round/, 'comment names basta_next_round');
  assert.match(raw32, /host/i, 'comment explains the host-only guard');
  assert.match(raw32, /result/i, 'comment explains the result-only guard');
  assert.match(raw32, /basta_answers/, 'comment explains the answer rows cleanup');
  assert.match(
    flat32,
    /create or replace function (?:public\.)?basta_next_round\s*\(\s*p_code text\s*\)\s*returns void/i,
  );
  assert.match(
    noComments32,
    /language\s+plpgsql\s+security\s+definer\s+set\s+search_path\s*=\s*public/i,
    'basta_next_round is plpgsql security definer with a fixed search_path',
  );
  assert.ok(functionBody32('basta_next_round').length > 0, 'basta_next_round has a body');
});

test('basta_next_round gates and enforces room/host/result guards before mutating', () => {
  const body = functionBody32('basta_next_round');
  assert.match(body, GATE, 'same app protocol gate errcode 42501 as join_room');
  assert.match(body, /select \* into r from rooms where id = p_code;/i);
  assert.match(body, /if not found then raise exception 'No existe la sala'; end if;/i);
  assert.match(
    body,
    /if r\.host_id is distinct from auth\.uid\(\) then raise exception '[^']+'[^;]*; end if;/i,
    'host guard rejects null and other users',
  );
  assert.match(
    body,
    /if r\.state <> 'result' then raise exception '[^']+'; end if;/i,
    'only a result room can start another round',
  );
  assert.match(body, /La partida todavía no termina/i, 'calm Spanish error before result');
  const guardAt = body.search(/if r\.state <> 'result'/i);
  const updateAt = body.search(/update rooms/i);
  const deleteAt = body.search(/delete from basta_answers/i);
  assert.ok(updateAt > guardAt, 'guards run before the room update');
  assert.ok(deleteAt > guardAt, 'guards run before deleting answers');
});

test('basta_next_round resets to lobby, keeps config keys and clears the letters and answers', () => {
  const body = functionBody32('basta_next_round');
  assert.match(
    body,
    /update rooms\s+set state = 'lobby',\s+started_at = null,\s+config = coalesce\(config, '\{\}'::jsonb\) - 'basta_letter' - 'basta_rolled_at'\s+where id = p_code;/i,
  );
  assert.match(
    body,
    /delete from basta_answers where room_code = p_code;/i,
    'deletes the room answer rows',
  );
  assert.doesNotMatch(body, /basta_mode\s*=|basta_categories\s*=/i, 'keeps the chosen mode and categories');
  assert.doesNotMatch(body, /from players\b/i, 'players stay in the room');
  assert.doesNotMatch(body, /delete from rooms/i, 'the room itself stays');
  assert.match(
    flat32,
    /grant execute on function (?:public\.)?basta_next_round\(text\) to authenticated;/i,
  );
});

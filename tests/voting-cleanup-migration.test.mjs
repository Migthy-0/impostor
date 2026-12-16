import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

/**
 * Migration 0028 removes the dead in-app voting schema and players.ready_at
 * after v2.9.0 moved Impostor to IRL voting (host reveal) and the last legacy
 * code references were removed. It must drop every dead object idempotently,
 * keep every live object, and leave no remaining migration function body
 * referencing a dropped object or column.
 */

const root = new URL('../', import.meta.url);
const MIGRATION = 'supabase/migrations/0028_drop_dead_voting.sql';
const raw = readFileSync(new URL(MIGRATION, root), 'utf8');
const noComments = raw.replace(/--.*$/gm, '');
const flat = noComments.replace(/\s+/g, ' ').toLowerCase();

function migrationFiles() {
  return readdirSync(new URL('supabase/migrations/', root))
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

function parseMigrations() {
  const functions = new Map();
  const droppedFunctions = new Set();
  const droppedTables = new Set();

  for (const file of migrationFiles()) {
    const sql = readFileSync(new URL(`supabase/migrations/${file}`, root), 'utf8')
      .replace(/--.*$/gm, '');

    const fnRe =
      /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z_][a-z0-9_]*)\s*\([\s\S]*?\)[\s\S]*?\bas\s+\$\$([\s\S]*?)\$\$/gi;
    for (const m of sql.matchAll(fnRe)) {
      const name = m[1].toLowerCase();
      functions.set(name, { file, body: m[2].toLowerCase() });
      droppedFunctions.delete(name);
    }

    for (const m of sql.matchAll(
      /drop\s+function\s+(?:if\s+exists\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi,
    )) {
      droppedFunctions.add(m[1].toLowerCase());
    }
    for (const m of sql.matchAll(
      /drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi,
    )) {
      droppedTables.add(m[1].toLowerCase());
    }
  }

  return { functions, droppedFunctions, droppedTables };
}

test('header documents rationale, dropped objects, irreversibility/rollback and old-client breakage', () => {
  assert.match(raw, /v2\.9\.0/i, 'rationale should cite v2\.9\.0');
  assert.match(raw, /IRL/i, 'rationale should say voting is IRL');
  assert.match(raw, /host[\s\S]*reveal/i, 'rationale should mention the host reveal');
  for (const obj of [
    'public.votes',
    'vote_ready',
    'votes_room_code_idx',
    '"own vote insert"',
    '"own vote read"',
    'supabase_realtime',
    'players.ready_at',
  ]) {
    assert.ok(raw.includes(obj), `header must name dropped object ${obj}`);
  }
  assert.match(raw, /irreversible/i, 'header must warn the votes data is irreversible');
  assert.match(raw, /rollback/i, 'header must include rollback SQL');
  assert.match(raw, /empty/i, 'header must say rollback recreates empty structures');
  assert.match(raw, /create table[\s\S]*?public\.votes/i, 'rollback must recreate votes');
  assert.match(raw, /create or replace function public\.vote_ready/i, 'rollback must recreate vote_ready');
  assert.match(
    raw,
    /alter table public\.players add column if not exists ready_at timestamptz/i,
    'rollback must restore players.ready_at',
  );
  assert.match(raw, /old clients/i, 'header must warn old clients');
  assert.match(raw, /vote screen/i, 'header must name the legacy vote screen');
  assert.match(raw, /error/i, 'header must say old clients would error');
});

test('drops the votes table with its policies, index and realtime publication entry', () => {
  assert.match(
    flat,
    /alter publication supabase_realtime drop table public\.votes/,
  );
  assert.match(flat, /drop policy if exists "own vote insert" on public\.votes/);
  assert.match(flat, /drop policy if exists "own vote read" on public\.votes/);
  assert.match(flat, /drop index if exists public\.votes_room_code_idx/);
  assert.match(flat, /drop table if exists public\.votes\b/);
});

test('drops the vote_ready RPC', () => {
  assert.match(flat, /drop function if exists public\.vote_ready\(text\)/);
});

test('drops players.ready_at idempotently and only that column', () => {
  assert.match(
    flat,
    /alter table public\.players drop column if exists ready_at/,
  );
  const droppedCols = [...flat.matchAll(/drop\s+column\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*)/g)]
    .map((m) => m[1]);
  assert.deepEqual(droppedCols, ['ready_at'], 'only the dead ready_at column is dropped');
});

test('every drop is guarded with if exists so the migration is idempotent', () => {
  assert.match(flat, /pg_publication_tables.*tablename = 'votes'/);
  for (const m of flat.matchAll(/\bdrop\s+(table|function|index|policy|column)\b/g)) {
    if (flat.slice(Math.max(0, m.index - 40), m.index).includes('publication')) continue;
    const statement = flat.slice(m.index, m.index + 70);
    assert.match(
      statement,
      /^drop\s+(?:table|function|index|policy|column)\s+if\s+exists\b/,
      `drop without IF EXISTS: ${statement}`,
    );
  }
  // The policy drops only need the table-exists guard because PostgreSQL has
  // no IF EXISTS for a missing relation in DROP POLICY.
  assert.match(flat, /to_regclass\('public\.votes'\) is not null/);
});

test('kept tables, RPCs and cleanup are not dropped', () => {
  for (const table of [
    'rooms',
    'players',
    'hands',
    'subasta_registrations',
    'auction_scores',
    'round_banks',
  ]) {
    assert.doesNotMatch(
      flat,
      new RegExp(`drop\\s+table\\s+(?:if\\s+exists\\s+)?(?:public\\.)?${table}\\b`),
      `must not drop live table ${table}`,
    );
  }
  for (const fn of [
    'cleanup_stale_data',
    'join_room',
    'app_proto_ok',
    'subasta_scores',
    'subasta_clear_item',
  ]) {
    assert.doesNotMatch(
      flat,
      new RegExp(`drop\\s+function\\s+(?:if\\s+exists\\s+)?(?:public\\.)?${fn}\\b`),
      `must not drop live function ${fn}`,
    );
  }
});

test('no remaining migration function or view references dropped objects after 0028', () => {
  const { functions, droppedFunctions, droppedTables } = parseMigrations();
  assert.ok(droppedTables.has('votes'), '0028 must drop public.votes');
  assert.ok(droppedFunctions.has('vote_ready'), '0028 must drop public.vote_ready');

  const remaining = [...functions.entries()].filter(
    ([name]) => !droppedFunctions.has(name),
  );
  assert.ok(remaining.length > 0, 'live migration functions should remain');

  for (const [name, info] of remaining) {
    for (const object of ['votes', 'vote_ready', 'ready_at']) {
      assert.doesNotMatch(
        info.body,
        new RegExp(`\\b${object}\\b`),
        `${name} (${info.file}) must not reference dropped ${object}`,
      );
    }
  }

  const cleanup = functions.get('cleanup_stale_data');
  assert.ok(cleanup, 'cleanup_stale_data must still exist');
  assert.doesNotMatch(
    cleanup.body,
    /\bvotes\b|\bvote_ready\b|\bready_at\b/,
    'cleanup_stale_data must not reference dropped voting objects',
  );

  const allSql = migrationFiles()
    .map((file) =>
      readFileSync(new URL(`supabase/migrations/${file}`, root), 'utf8')
        .replace(/--.*$/gm, '')
        .toLowerCase(),
    )
    .join('\n');
  assert.doesNotMatch(
    allSql,
    /create\s+(?:or\s+replace\s+)?view[\s\S]*?\b(?:votes|vote_ready)\b/,
    'no migration view may reference a dropped voting object',
  );
});

test('live code no longer references dropped voting schema or ready_at; cast-vote is gone', () => {
  assert.equal(
    existsSync(new URL('supabase/functions/cast-vote', root)),
    false,
    'the cast-vote edge function must be deleted',
  );
  const liveFiles = [
    'supabase/functions/start-round/index.ts',
    'supabase/functions/round-action/index.ts',
    'e2e/support/fake-supabase.mjs',
    'src/games/impostor/screens/vote.js',
    'src/games/impostor/screens/card.js',
    'src/shared/state.js',
    'src/shared/icons.js',
  ];
  const dead = [
    /\bready_at\b/,
    /\bvote_ready\b/,
    /\bvotes_cast\b/,
    /\bvote_deadline\b/,
    /\bvote_seconds\b/,
    /\breveal_on_eliminate\b/,
    /\bcast-vote\b/,
    /\bnext-vote\b/,
    /\bvoting\b/,
    /\beliminated\b/,
    /\bvotes\b/,
    /from\(['"]votes['"]\)/,
    /table\s*===\s*['"]votes['"]/,
    /res\.votes\b/,
  ];
  for (const file of liveFiles) {
    const source = readFileSync(new URL(file, root), 'utf8');
    for (const pattern of dead) {
      assert.doesNotMatch(source, pattern, `${file} still references dead voting data: ${pattern}`);
    }
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { publicCatalog, auctionScoreRows } from '../supabase/functions/_shared/auction-catalog.js';

/**
 * Subasta AI scores (S8): the 5 criteria stay private during the game.
 * - rooms.config.catalog keeps today's shape (name, note, tier) and never
 *   carries scores: every player in the room can read that JSON.
 * - the scores live in public.auction_scores, which has RLS on, no policy and
 *   no client grant, and are exposed ONLY through the subasta_scores RPC,
 *   to a player of that room, only while the room shows its result.
 */

const sql = readFileSync(
  new URL('../supabase/migrations/0025_auction_scores.sql', import.meta.url),
  'utf8',
);
const flat = sql.replace(/\s+/g, ' ').toLowerCase();
const fn = readFileSync(
  new URL('../supabase/functions/subasta-catalog/index.ts', import.meta.url),
  'utf8',
);
const catalogSrc = readFileSync(
  new URL('../supabase/functions/_shared/auction-catalog.js', import.meta.url),
  'utf8',
);

const SCORE_COLUMNS = ['aura', 'trayectoria', 'utilidad', 'quimica', 'legado'];

function item(name, puntos, tier = 'popular') {
  return { name, note: `${name} y su nota.`, tier, puntos };
}

test('auction_scores has one row per catalog item and dies with its room', () => {
  assert.match(flat, /create table if not exists public\.auction_scores/);
  assert.match(
    flat,
    /room_code text not null references rooms ?\( ?id ?\) on delete cascade/,
  );
  assert.match(flat, /name text not null/);
  for (const col of SCORE_COLUMNS) {
    assert.match(flat, new RegExp(`${col} numeric\\(3,1\\)`), `columna ${col} con numeric(3,1)`);
  }
  assert.match(flat, /primary key ?\( ?room_code ?, ?name ?\)/);
});

test('auction_scores is private: RLS on, no policy, no client grant', () => {
  assert.match(flat, /alter table public\.auction_scores enable row level security/);
  assert.ok(!/create policy/.test(flat), 'la tabla no lleva políticas de cliente');
  assert.match(flat, /revoke all on public\.auction_scores from anon, authenticated/);
  assert.match(flat, /grant all on public\.auction_scores to service_role/);
});

test('subasta_scores returns the five criteria only to a player, only on result', () => {
  assert.match(flat, /create or replace function public\.subasta_scores ?\( ?p_code text ?\)/);
  assert.match(flat, /returns table ?\( ?name text, aura numeric, trayectoria numeric, utilidad numeric, quimica numeric, legado numeric ?\)/);
  assert.match(flat, /security definer/);
  assert.match(flat, /set search_path = public/);
  // A member of that room: players.id = auth.uid().
  assert.match(flat, /from players p/);
  assert.match(flat, /p\.id = auth\.uid\(\)/);
  assert.match(flat, /p\.room_code = p_code/);
  // And only once the game showed its result.
  assert.match(flat, /r\.state = 'result'/);
  assert.match(flat, /grant execute on function public\.subasta_scores\(text\) to authenticated, anon/);
});

test('publicCatalog keeps today rooms.config shape and drops every score', () => {
  const stored = [item('Goku', { aura: 9.5, trayectoria: 8, utilidad: 7, quimica: 6, legado: 10 })];
  assert.deepEqual(publicCatalog(stored), [{ name: 'Goku', note: 'Goku y su nota.', tier: 'popular' }]);
  assert.deepEqual(Object.keys(publicCatalog(stored)[0]), ['name', 'note', 'tier']);
});

test('auctionScoreRows turns the final catalog into private rows', () => {
  const stored = [
    item('Goku', { aura: 9.5, trayectoria: 8, utilidad: 7, quimica: 6, legado: 10 }, 'popular'),
    item('Bulma', { aura: 4, trayectoria: 5, utilidad: 9, quimica: 8, legado: 7 }, 'sabotaje'),
    { name: 'Sinnada', note: 'Sin puntos.', tier: 'medio' },
  ];
  assert.deepEqual(auctionScoreRows('ABCD', stored), [
    { room_code: 'ABCD', name: 'Goku', aura: 9.5, trayectoria: 8, utilidad: 7, quimica: 6, legado: 10 },
    { room_code: 'ABCD', name: 'Bulma', aura: 4, trayectoria: 5, utilidad: 9, quimica: 8, legado: 7 },
  ]);
});

test('auctionScoreRows writes every catalog item exactly once', () => {
  const stored = Array.from({ length: 6 }, (_, i) =>
    item(`Personaje ${i}`, { aura: i, trayectoria: i, utilidad: i, quimica: i, legado: i }),
  );
  const rows = auctionScoreRows('WXYZ', stored);
  assert.equal(rows.length, 6);
  assert.equal(new Set(rows.map((r) => r.name)).size, 6);
});

test('subasta-catalog stores the catalog without scores and replaces the private rows', () => {
  assert.match(fn, /const catalog = publicCatalog\(stored\)/);
  assert.match(fn, /auctionScoreRows\(/);
  // rooms.config only ever receives that stripped catalog, never a raw item.
  assert.match(fn, /config: \{\s*\.\.\.room\.config,\s*catalog,/);
  assert.ok(!/tier:/.test(fn), 'los ítems no se arman a mano en la función');
  const fnFlat = fn.replace(/\s+/g, ' ');
  const del = fnFlat.indexOf(".from('auction_scores') .delete()");
  const ins = fnFlat.indexOf(".from('auction_scores') .insert(");
  assert.ok(del > -1, 'el catálogo anterior se borra (delete)');
  assert.ok(ins > del, 'después se insertan las filas nuevas');
});

test('the catalog prompt names the five criteria verbatim', () => {
  for (const name of [
    'Aura',
    'Trayectoria e Historia',
    'Utilidad Real / Práctica',
    'Química / Escenas y Comedia',
    'Legado / Impacto',
  ]) {
    assert.ok(catalogSrc.includes(name), `falta el criterio ${name}`);
  }
});

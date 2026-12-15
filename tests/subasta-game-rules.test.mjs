import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_MONEY,
  SLOTS_PER_PLAYER,
  MAX_FIX_PRICE,
  buildLots,
  currentLotIndex,
  playerStats,
  statsExcludingLot,
  canWin,
  blockedReason,
  maxLivePrice,
  liveBlockMessage,
  applyLot,
  clearLot,
  recomputePlayers,
  autoAssignRemaining,
  isFinished,
  fixPreview,
  historyEntries,
  reconcileLots,
  starterIndexAfter,
} from '../src/games/subasta/game-rules.js';

const PLAYERS = [
  { id: 'p1', name: 'Alex', money: 20, items: [], slots: 4 },
  { id: 'p2', name: 'Mari', money: 20, items: [], slots: 4 },
  { id: 'p3', name: 'Chuy', money: 20, items: [], slots: 4 },
];
const ITEMS = [
  { name: 'Goku' }, { name: 'Vegeta' }, { name: 'Bulma' },
  { name: 'Krilin' }, { name: 'Gohan' }, { name: 'Piccolo' },
];

function lotsWith(entries) {
  const lots = buildLots(ITEMS);
  for (const [index, winnerId, price] of entries) {
    lots[index] = { ...lots[index], winner_id: winnerId, price, auto: false };
  }
  return lots;
}

test('rules constants keep the approved game: $20, 4 slots, $20 max fix price', () => {
  assert.equal(BASE_MONEY, 20);
  assert.equal(SLOTS_PER_PLAYER, 4);
  assert.equal(MAX_FIX_PRICE, 20);
});

test('buildLots keeps every catalog item pending in order', () => {
  const lots = buildLots(ITEMS);
  assert.deepEqual(lots.map((l) => l.name), ITEMS.map((i) => i.name));
  assert.ok(lots.every((l) => l.winner_id === null && l.price === 0 && l.auto === false));
  assert.equal(currentLotIndex(lots), 0);
  assert.equal(currentLotIndex(lotsWith([[0, 'p1', 5], [1, 'p2', 3]])), 2);
});

test('playerStats starts everybody at $20 and 4 slots and subtracts won lots', () => {
  const lots = lotsWith([[0, 'p2', 5], [1, 'p2', 5], [2, 'p3', 1]]);
  const stats = playerStats(lots, PLAYERS);
  assert.equal(stats.p1.money, 20);
  assert.equal(stats.p1.used, 0);
  assert.equal(stats.p2.money, 10);
  assert.equal(stats.p2.used, 2);
  assert.equal(stats.p3.money, 19);
  assert.equal(stats.p3.used, 1);
});

test('canWin, blockedReason and maxLivePrice expose the visible reasons', () => {
  const full = lotsWith([[0, 'p1', 1], [1, 'p1', 1], [2, 'p1', 1], [3, 'p1', 1]]);
  const broke = lotsWith([[0, 'p2', 20]]);
  const lots = [...full.slice(0, 4), ...broke.slice(4)];
  // keep p2 broke with a 20 lot at index 4
  lots[4] = { ...lots[4], winner_id: 'p2', price: 20, auto: false };
  const stats = playerStats(lots, PLAYERS);
  assert.equal(canWin(stats, 'p1'), false);
  assert.equal(blockedReason(stats, 'p1'), 'Lleno: 4 de 4 lugares');
  assert.equal(canWin(stats, 'p2'), false);
  assert.equal(blockedReason(stats, 'p2'), 'Sin dinero');
  assert.equal(canWin(stats, 'p3'), true);
  assert.equal(blockedReason(stats, 'p3'), '');
  assert.equal(maxLivePrice(stats), 20);

  const onlyChuyOpen = {
    p1: { money: 0, used: 3 },
    p2: { money: 0, used: 4 },
    p3: { money: 7, used: 1 },
  };
  assert.equal(maxLivePrice(onlyChuyOpen), 7);
  assert.equal(maxLivePrice({ p1: { money: 0, used: 4 } }), 1);
});

test('liveBlockMessage blocks a tap when the live price exceeds the player money', () => {
  const p = { id: 'p2', name: 'Mari' };
  assert.equal(liveBlockMessage(p, { money: 10, used: 2 }, 4), '');
  assert.equal(
    liveBlockMessage(p, { money: 3, used: 2 }, 4),
    'Mari tiene máximo $3. Baja el precio para dárselo.',
  );
});

test('applyLot records the winner at the live price and clearLot returns it to pending', () => {
  const lots = buildLots(ITEMS);
  const after = applyLot(lots, 0, 'p2', 4);
  assert.equal(after[0].winner_id, 'p2');
  assert.equal(after[0].price, 4);
  assert.equal(lots[0].winner_id, null, 'applyLot must not mutate the input');
  const cleared = clearLot(after, 0);
  assert.equal(cleared[0].winner_id, null);
  assert.equal(cleared[0].price, 0);
  assert.equal(currentLotIndex(cleared), 0);
});

test('recomputePlayers rebuilds money and items from the recorded lots', () => {
  const lots = lotsWith([[0, 'p2', 5], [1, 'p3', 2], [2, 'p2', 3]]);
  const next = recomputePlayers(PLAYERS, lots);
  const mari = next.find((p) => p.id === 'p2');
  assert.equal(mari.money, 12);
  assert.deepEqual(mari.items, [
    { name: 'Goku', cost: 5 },
    { name: 'Bulma', cost: 3 },
  ]);
  const chuy = next.find((p) => p.id === 'p3');
  assert.equal(chuy.money, 18);
  assert.deepEqual(chuy.items, [{ name: 'Vegeta', cost: 2 }]);
  assert.equal(next.find((p) => p.id === 'p1').money, 20);
});

test('autoAssignRemaining gives the rest to the last open player at $0 and ends the game', () => {
  // Alex full (0-3), Mari full (4-7), Chuy has 1 item (8), index 9 pending.
  const items10 = [...ITEMS, { name: 'Trunks' }, { name: 'Yamcha' }, { name: 'Videl' }, { name: 'Goten' }];
  const lots = buildLots(items10);
  for (const [i, id, price] of [
    [0, 'p1', 1], [1, 'p1', 1], [2, 'p1', 1], [3, 'p1', 1],
    [4, 'p2', 1], [5, 'p2', 1], [6, 'p2', 1], [7, 'p2', 1],
    [8, 'p3', 2],
  ]) {
    lots[i] = { ...lots[i], winner_id: id, price };
  }
  const auto = autoAssignRemaining(lots, PLAYERS);
  assert.equal(auto.changed, true);
  assert.equal(auto.assignedTo, 'p3');
  assert.equal(auto.count, 1);
  assert.equal(auto.lots[9].winner_id, 'p3');
  assert.equal(auto.lots[9].price, 0);
  assert.equal(auto.lots[9].auto, true);
  assert.equal(currentLotIndex(auto.lots), -1);
  assert.equal(isFinished(auto.lots, PLAYERS), true);

  // Two open players: no auto-assignment.
  const twoOpen = lotsWith([[0, 'p1', 1]]);
  const none = autoAssignRemaining(twoOpen, PLAYERS);
  assert.equal(none.changed, false);
  assert.equal(none.assignedTo, null);
  assert.equal(isFinished(twoOpen, PLAYERS), false);

  // All full already: no pending left to assign, game is still finished.
  const full = lots.map((lot, i) => (i === 9 ? { ...lot, winner_id: 'p3', price: 1 } : lot));
  const nonePending = autoAssignRemaining(full, PLAYERS);
  assert.equal(nonePending.changed, false);
  assert.equal(isFinished(full, PLAYERS), true);
});

test('fixPreview recomputes money and slots live and flags invalid states', () => {
  // 6 items: Alex full (0-3 at $1). Chuy won lot 4 at $15 (money 5,
  // 1 slot used). Lot 5 is pending.
  const lots = buildLots(ITEMS);
  for (const [i, id, price] of [[0, 'p1', 1], [1, 'p1', 1], [2, 'p1', 1], [3, 'p1', 1], [4, 'p3', 15]]) {
    lots[i] = { ...lots[i], winner_id: id, price };
  }
  const ok = fixPreview(lots, PLAYERS, { index: 5, winnerId: 'p2', price: 5 });
  assert.equal(ok.valid, true);
  assert.equal(ok.warn, '');
  assert.equal(ok.money, 15);
  assert.equal(ok.used, 1);

  // Chuy only has $5 left: a $6 price is invalid with the blocking message.
  const overMoney = fixPreview(lots, PLAYERS, { index: 5, winnerId: 'p3', price: 6 });
  assert.equal(overMoney.moneyOver, true);
  assert.equal(overMoney.valid, false);
  assert.equal(overMoney.warn, 'Chuy tiene máximo $5: baja el precio.');

  // Chuy already has 4 lots (4-7 in an 8-item catalog): correcting lot 0 to
  // Chuy excludes lot 0, so Chuy still has 4 -> slot over.
  const items8 = [...ITEMS, { name: 'Trunks' }, { name: 'Yamcha' }];
  const lots8 = buildLots(items8);
  for (const [i, id, price] of [
    [0, 'p1', 1], [1, 'p1', 1], [2, 'p1', 1], [3, 'p1', 1],
    [4, 'p3', 1], [5, 'p3', 1], [6, 'p3', 1], [7, 'p3', 1],
  ]) {
    lots8[i] = { ...lots8[i], winner_id: id, price };
  }
  const overSlots = fixPreview(lots8, PLAYERS, { index: 0, winnerId: 'p3', price: 1 });
  assert.equal(overSlots.slotOver, true);
  assert.equal(overSlots.valid, false);
  assert.equal(overSlots.warn, 'Chuy ya tiene 4 de 4 lugares.');
});

test('historyEntries lists recorded lots newest first including auto-assigned ones', () => {
  const lots = lotsWith([[0, 'p1', 4], [1, 'p2', 5]]);
  lots[2] = { ...lots[2], winner_id: 'p3', price: 0, auto: true };
  assert.deepEqual(
    historyEntries(lots).map((h) => [h.index, h.name, h.winner_id, h.price, h.auto]),
    [
      [2, 'Bulma', 'p3', 0, true],
      [1, 'Vegeta', 'p2', 5, false],
      [0, 'Goku', 'p1', 4, false],
    ],
  );
});

test('reconcileLots registers, corrects by newest row and removes deleted seen lots', () => {
  const lots = buildLots(ITEMS);
  // Host's own new registration for the current lot.
  const r1 = reconcileLots({
    lots,
    rows: [{ item_index: 0, player_id: 'p1', winner_id: 'p2', price: 4, confirmed: true, created_at: '2026-01-01T00:00:01Z' }],
    seenIndices: [],
    maxIndex: ITEMS.length,
  });
  assert.equal(r1.changed, true);
  assert.deepEqual(r1.registered, [0]);
  assert.equal(r1.lots[0].winner_id, 'p2');
  assert.equal(r1.lots[0].price, 4);

  // Another phone corrected (upserted its own row newer): newest row wins.
  const r2 = reconcileLots({
    lots: r1.lots,
    rows: [
      { item_index: 0, player_id: 'p1', winner_id: 'p2', price: 4, confirmed: true, created_at: '2026-01-01T00:00:01Z' },
      { item_index: 0, player_id: 'p3', winner_id: 'p3', price: 6, confirmed: true, created_at: '2026-01-01T00:00:09Z' },
    ],
    seenIndices: r1.seen,
    maxIndex: ITEMS.length,
  });
  assert.equal(r2.changed, true);
  assert.deepEqual(r2.corrected, [0]);
  assert.equal(r2.lots[0].winner_id, 'p3');
  assert.equal(r2.lots[0].price, 6);

  // Removal: rows for index 0 are gone (after it was seen) -> lot back to pending.
  const r3 = reconcileLots({
    lots: r2.lots,
    rows: [],
    seenIndices: r2.seen,
    maxIndex: ITEMS.length,
  });
  assert.equal(r3.changed, true);
  assert.deepEqual(r3.removed, [0]);
  assert.equal(r3.lots[0].winner_id, null);

  // Auto-assigned lots have no registration rows and must never be removed.
  const autoLots = buildLots(ITEMS);
  autoLots[0] = { ...autoLots[0], winner_id: 'p2', price: 0, auto: true };
  const r4 = reconcileLots({ lots: autoLots, rows: [], seenIndices: [0], maxIndex: ITEMS.length });
  assert.equal(r4.changed, false);
  assert.equal(r4.lots[0].winner_id, 'p2');
});

test('starterIndexAfter moves the turn to the player after the latest winner', () => {
  const players = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const order = [0, 1, 2];
  assert.equal(starterIndexAfter(buildLots(ITEMS), players, order, 0), 0);
  const lots = lotsWith([[0, 'b', 3]]);
  assert.equal(starterIndexAfter(lots, players, order, 0), 2);
  lots[1] = { ...lots[1], winner_id: 'c', price: 2 };
  assert.equal(starterIndexAfter(lots, players, order, 0), 0);
});

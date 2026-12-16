import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_MONEY,
  SLOTS_PER_PLAYER,
  buildLots,
  recomputePlayers,
  playerStats,
  reconcileLots,
  autoAssignRemaining,
  isFinished,
} from '../src/games/subasta/game-rules.js';

const PLAYERS = [
  { id: 'p1', name: 'Alex', money: BASE_MONEY, items: [], slots: SLOTS_PER_PLAYER },
  { id: 'p2', name: 'Mari', money: BASE_MONEY, items: [], slots: SLOTS_PER_PLAYER },
];
const ITEMS_2 = [{ name: 'A' }, { name: 'B' }];

test('(1) two rows for the same lot from different phones produce one winner and conserve money (newest wins)', () => {
  const lots = buildLots(ITEMS_2);
  const rows = [
    {
      item_index: 0,
      player_id: 'p1',
      winner_id: 'p1',
      price: 4,
      confirmed: true,
      created_at: '2026-01-01T00:00:01Z',
    },
    {
      item_index: 0,
      player_id: 'p2',
      winner_id: 'p2',
      price: 6,
      confirmed: true,
      created_at: '2026-01-01T00:00:02Z',
    },
  ];

  const result = reconcileLots({
    lots,
    rows,
    seenIndices: [],
    maxIndex: ITEMS_2.length,
  });

  assert.equal(result.lots.filter((lot) => lot.winner_id).length, 1, 'exactly one winner');
  assert.equal(result.lots[0].winner_id, 'p2', 'the newest row wins');
  assert.equal(result.lots[0].price, 6);

  const rebuilt = recomputePlayers(PLAYERS, result.lots);
  const byId = Object.fromEntries(rebuilt.map((p) => [p.id, p]));
  assert.equal(byId.p1.money, BASE_MONEY);
  assert.equal(byId.p2.money, BASE_MONEY - 6);
  assert.equal(
    rebuilt.reduce((sum, p) => sum + p.money, 0),
    PLAYERS.length * BASE_MONEY - 6,
    'money is conserved (charged once, no duplicate winner)',
  );
});

test('(2) equal timestamps pick the same winner regardless of row order (player_id tie-break)', () => {
  const rowP1 = {
    item_index: 0,
    player_id: 'p1',
    winner_id: 'p1',
    price: 4,
    confirmed: true,
    created_at: '2026-01-01T00:00:00Z',
  };
  const rowP2 = {
    item_index: 0,
    player_id: 'p2',
    winner_id: 'p2',
    price: 6,
    confirmed: true,
    created_at: '2026-01-01T00:00:00Z',
  };

  const forward = reconcileLots({
    lots: buildLots(ITEMS_2),
    rows: [rowP1, rowP2],
    seenIndices: [],
    maxIndex: ITEMS_2.length,
  });
  const reversed = reconcileLots({
    lots: buildLots(ITEMS_2),
    rows: [rowP2, rowP1],
    seenIndices: [],
    maxIndex: ITEMS_2.length,
  });

  assert.equal(forward.lots[0].winner_id, reversed.lots[0].winner_id);
  assert.equal(forward.lots[0].price, reversed.lots[0].price);
  assert.equal(forward.lots[0].winner_id, 'p2', 'p2 wins the deterministic tie-break');
  assert.equal(forward.lots[0].price, 6);
});

test('(3) a correction racing a new registration cannot produce negative money', () => {
  const lots = buildLots(ITEMS_2);
  lots[1] = { ...lots[1], winner_id: 'p2', price: 1, auto: false };
  const rows = [
    {
      item_index: 1,
      player_id: 'p1',
      winner_id: 'p1',
      price: 20,
      confirmed: true,
      created_at: '2026-01-01T00:00:01Z',
    },
    {
      item_index: 0,
      player_id: 'p2',
      winner_id: 'p1',
      price: 20,
      confirmed: true,
      created_at: '2026-01-01T00:00:02Z',
    },
  ];

  const result = reconcileLots({
    lots,
    rows,
    seenIndices: [1],
    maxIndex: ITEMS_2.length,
    players: PLAYERS,
  });

  assert.deepEqual(result.rejected, [1], 'the over-budget correction is rejected');

  const stats = playerStats(result.lots, PLAYERS);
  for (const player of PLAYERS) {
    assert.ok(
      stats[player.id].money >= 0,
      `${player.id} money must not be negative (got ${stats[player.id].money})`,
    );
  }
  for (const player of recomputePlayers(PLAYERS, result.lots)) {
    assert.ok(player.money >= 0, `${player.id} rebuilt money must not be negative`);
  }
});

test('(4) a correction racing a registration cannot exceed four slots after auto-assignment', () => {
  const items = Array.from({ length: 6 }, (_, i) => ({ name: `Lot ${i + 1}` }));
  const lots = buildLots(items);
  for (const index of [0, 1, 2]) {
    lots[index] = { ...lots[index], winner_id: 'p1', price: 1, auto: false };
  }
  lots[3] = { ...lots[3], winner_id: 'p2', price: 1, auto: false };
  const rows = [
    {
      item_index: 3,
      player_id: 'p1',
      winner_id: 'p1',
      price: 1,
      confirmed: true,
      created_at: '2026-01-01T00:00:01Z',
    },
    {
      item_index: 4,
      player_id: 'p2',
      winner_id: 'p1',
      price: 1,
      confirmed: true,
      created_at: '2026-01-01T00:00:02Z',
    },
  ];

  const result = reconcileLots({
    lots,
    rows,
    seenIndices: [3],
    maxIndex: items.length,
    players: PLAYERS,
  });
  assert.deepEqual(result.rejected, [4], 'the fifth-slot registration is rejected');
  const auto = autoAssignRemaining(result.lots, PLAYERS);
  const stats = playerStats(auto.lots, PLAYERS);

  assert.ok(
    stats.p1.used <= SLOTS_PER_PLAYER,
    `p1 must not exceed four slots (got ${stats.p1.used})`,
  );
  assert.ok(stats.p1.money >= 0, 'p1 money must stay non-negative');
  assert.equal(
    auto.lots.filter((lot) => lot.winner_id === 'p1').length <= SLOTS_PER_PLAYER,
    true,
  );
  assert.equal(isFinished(auto.lots, PLAYERS), true, 'auto-assignment still ends the game');
});

test('(5) invalid price or unknown winner is rejected and keeps the previous lot', () => {
  const lots = buildLots(ITEMS_2);
  lots[0] = { ...lots[0], winner_id: 'p1', price: 5, auto: false };

  const zero = reconcileLots({
    lots,
    rows: [{ item_index: 0, player_id: 'p1', winner_id: 'p2', price: 0, confirmed: true, created_at: '2026-01-01T00:00:01Z' }],
    seenIndices: [0],
    maxIndex: ITEMS_2.length,
    players: PLAYERS,
  });
  assert.deepEqual(zero.rejected, [0]);
  assert.equal(zero.lots[0].winner_id, 'p1', 'a $0 price must not replace the lot');
  assert.equal(zero.lots[0].price, 5);
  assert.equal(zero.changed, false);

  const over = reconcileLots({
    lots,
    rows: [{ item_index: 0, player_id: 'p1', winner_id: 'p2', price: 25, confirmed: true, created_at: '2026-01-01T00:00:01Z' }],
    seenIndices: [0],
    maxIndex: ITEMS_2.length,
    players: PLAYERS,
  });
  assert.deepEqual(over.rejected, [0]);
  assert.equal(over.lots[0].winner_id, 'p1', 'a price above $20 must not replace the lot');
  assert.equal(over.lots[0].price, 5);

  const unknown = reconcileLots({
    lots,
    rows: [{ item_index: 0, player_id: 'p9', winner_id: 'p9', price: 5, confirmed: true, created_at: '2026-01-01T00:00:01Z' }],
    seenIndices: [0],
    maxIndex: ITEMS_2.length,
    players: PLAYERS,
  });
  assert.deepEqual(unknown.rejected, [0]);
  assert.equal(unknown.lots[0].winner_id, 'p1', 'an unknown winner must not replace the lot');
  assert.equal(unknown.lots[0].price, 5);
});

test('(6) an over-budget correction is rejected and keeps the valid previous lot', () => {
  const lots = buildLots(ITEMS_2);
  lots[0] = { ...lots[0], winner_id: 'p1', price: 10, auto: false };
  lots[1] = { ...lots[1], winner_id: 'p1', price: 8, auto: false };

  const rejected = reconcileLots({
    lots,
    rows: [{ item_index: 0, player_id: 'p1', winner_id: 'p1', price: 13, confirmed: true, created_at: '2026-01-01T00:00:01Z' }],
    seenIndices: [0],
    maxIndex: ITEMS_2.length,
    players: PLAYERS,
  });
  assert.deepEqual(rejected.rejected, [0]);
  assert.equal(rejected.lots[0].winner_id, 'p1');
  assert.equal(rejected.lots[0].price, 10, 'the previous $10 award is preserved');
  assert.equal(rejected.changed, false);
  assert.equal(playerStats(rejected.lots, PLAYERS).p1.money, 2);

  const accepted = reconcileLots({
    lots,
    rows: [{ item_index: 0, player_id: 'p1', winner_id: 'p1', price: 12, confirmed: true, created_at: '2026-01-01T00:00:01Z' }],
    seenIndices: [0],
    maxIndex: ITEMS_2.length,
    players: PLAYERS,
  });
  assert.deepEqual(accepted.rejected, []);
  assert.equal(accepted.lots[0].price, 12, 'a correction that leaves exactly $0 is accepted');
});

test('(7) own-row removal keeps another phone proposal authoritative and host item-clear releases the lot', () => {
  const lots = buildLots(ITEMS_2);
  lots[0] = { ...lots[0], winner_id: 'p1', price: 4, auto: false };
  const otherPhoneRow = {
    item_index: 0,
    player_id: 'p2',
    winner_id: 'p2',
    price: 6,
    confirmed: true,
    created_at: '2026-01-01T00:00:02Z',
  };

  // p1 deleted only its own row; the remaining p2 row still reconciles by
  // consensus and conserves money/slots.
  const afterOwnRemoval = reconcileLots({
    lots,
    rows: [otherPhoneRow],
    seenIndices: [0],
    maxIndex: ITEMS_2.length,
    players: PLAYERS,
  });
  assert.deepEqual(afterOwnRemoval.corrected, [0]);
  assert.equal(afterOwnRemoval.lots[0].winner_id, 'p2');
  assert.equal(afterOwnRemoval.lots[0].price, 6);
  assert.equal(playerStats(afterOwnRemoval.lots, PLAYERS).p1.money, BASE_MONEY);
  assert.equal(playerStats(afterOwnRemoval.lots, PLAYERS).p2.money, BASE_MONEY - 6);

  // The host's scoped item-clear removes every row for that item: the lot
  // returns to pending and the previous winner's money/items are released.
  const afterHostClear = reconcileLots({
    lots: afterOwnRemoval.lots,
    rows: [],
    seenIndices: afterOwnRemoval.seen,
    maxIndex: ITEMS_2.length,
    players: PLAYERS,
  });
  assert.deepEqual(afterHostClear.removed, [0]);
  assert.equal(afterHostClear.lots[0].winner_id, null);
  assert.equal(afterHostClear.lots[0].price, 0);
  const rebuilt = recomputePlayers(PLAYERS, afterHostClear.lots);
  for (const player of rebuilt) {
    assert.equal(player.money, BASE_MONEY);
    assert.deepEqual(player.items, []);
  }
});

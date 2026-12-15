/**
 * Pure rules for the Subasta in-game screen (design/estilo-cartelera/05,
 * Registro D): $20 per player, 4 slots each, one tap saves a lot at the live
 * price and advances, the last player with free slots auto-receives what is
 * left at $0 and the game ends. No DOM, no Supabase: node --test exercises
 * every rule here, including the live recompute of the correction sheet and
 * the host's registration reconciliation.
 */

export const BASE_MONEY = 20;
export const SLOTS_PER_PLAYER = 4;
export const MIN_PRICE = 1;
export const MAX_FIX_PRICE = 20;

const priceOf = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

/** One pending lot per catalog item, in catalog order. */
export function buildLots(items = []) {
  return (Array.isArray(items) ? items : []).map((item, index) => ({
    index,
    name: item?.name ?? `Lote ${index + 1}`,
    winner_id: null,
    price: 0,
    auto: false,
  }));
}

/** Normalize a snapshot's lots against the current catalog (keeps names). */
export function normalizeLots(rawLots, items = []) {
  const catalog = Array.isArray(items) ? items : [];
  const source = Array.isArray(rawLots) ? rawLots : [];
  const length = Math.max(catalog.length, source.length);
  return Array.from({ length }, (_, index) => {
    const lot = source[index] ?? {};
    return {
      index,
      name: lot.name ?? catalog[index]?.name ?? `Lote ${index + 1}`,
      winner_id: typeof lot.winner_id === 'string' && lot.winner_id ? lot.winner_id : null,
      price: priceOf(lot.price),
      auto: lot.auto === true,
    };
  });
}

/** Index of the first pending lot, or -1 when every lot has a winner. */
export function currentLotIndex(lots = []) {
  return (Array.isArray(lots) ? lots : []).findIndex((lot) => !lot?.winner_id);
}

/** Current $/slots of every player, derived from the recorded lots. */
export function playerStats(lots = [], players = [], { excludeIndex = -1, override = null } = {}) {
  const out = {};
  for (const p of Array.isArray(players) ? players : []) {
    out[p.id] = { money: BASE_MONEY, used: 0 };
  }
  (Array.isArray(lots) ? lots : []).forEach((lot, index) => {
    if (index === excludeIndex || !lot?.winner_id) return;
    const stat = out[lot.winner_id];
    if (!stat) return;
    stat.money -= priceOf(lot.price);
    stat.used += 1;
  });
  if (override?.winnerId) {
    const stat = out[override.winnerId];
    if (stat) {
      stat.money -= priceOf(override.price);
      stat.used += 1;
    }
  }
  return out;
}

export function statsExcludingLot(lots = [], players = [], index = -1) {
  return playerStats(lots, players, { excludeIndex: index });
}

/** A player can win when they still have a slot and at least $1. */
export function canWin(stats, playerId) {
  const stat = stats?.[playerId];
  if (!stat) return false;
  return stat.used < SLOTS_PER_PLAYER && stat.money >= MIN_PRICE;
}

/** Visible reason on a disabled target row ('' when the player can win). */
export function blockedReason(stats, playerId) {
  const stat = stats?.[playerId];
  if (!stat) return '';
  if (stat.used >= SLOTS_PER_PLAYER) return 'Lleno: 4 de 4 lugares';
  if (stat.money < MIN_PRICE) return 'Sin dinero';
  return '';
}

/** The live price can go up to the richest player who can still bid. */
export function maxLivePrice(stats) {
  let max = 0;
  for (const stat of Object.values(stats ?? {})) {
    if (stat.used < SLOTS_PER_PLAYER && stat.money > 0 && stat.money > max) max = stat.money;
  }
  return Math.max(MIN_PRICE, max);
}

/** Blocking message when the live price exceeds the tapped player's money. */
export function liveBlockMessage(player, stat, price) {
  if (!player || !stat) return '';
  if (priceOf(price) > stat.money) {
    return `${player.name} tiene máximo $${Math.max(0, stat.money)}. Baja el precio para dárselo.`;
  }
  return '';
}

/** Record a winner for one lot at the given price (new array). */
export function applyLot(lots = [], index, winnerId, price) {
  return (Array.isArray(lots) ? lots : []).map((lot, i) =>
    i === index
      ? { ...lot, winner_id: winnerId, price: priceOf(price), auto: false }
      : { ...lot },
  );
}

/** Return one lot to pending (new array). */
export function clearLot(lots = [], index) {
  return (Array.isArray(lots) ? lots : []).map((lot, i) =>
    i === index ? { ...lot, winner_id: null, price: 0, auto: false } : { ...lot },
  );
}

/** Rebuild each player's money and items from the recorded lots. */
export function recomputePlayers(players = [], lots = []) {
  const next = (Array.isArray(players) ? players : []).map((p) => ({
    ...p,
    money: BASE_MONEY,
    items: [],
    slots: Number.isFinite(p?.slots) ? p.slots : SLOTS_PER_PLAYER,
  }));
  const byId = new Map(next.map((p) => [p.id, p]));
  for (const lot of Array.isArray(lots) ? lots : []) {
    if (!lot?.winner_id) continue;
    const winner = byId.get(lot.winner_id);
    if (!winner) continue;
    const cost = priceOf(lot.price);
    winner.money -= cost;
    winner.items.push({ name: lot.name, cost });
  }
  return next;
}

/** Every player has 4 items, or every lot has a winner. */
export function isFinished(lots = [], players = []) {
  const list = Array.isArray(lots) ? lots : [];
  if (!Array.isArray(players) || players.length === 0) return false;
  const stats = playerStats(list, players);
  if (players.every((p) => (stats[p.id]?.used ?? 0) >= SLOTS_PER_PLAYER)) return true;
  return list.length > 0 && list.every((lot) => !!lot?.winner_id);
}

/**
 * When exactly one player still has open slots, every remaining item goes to
 * them at $0 (up to their free slots) and the game ends. Returns a new array
 * plus who received the auto-assigned lots.
 */
export function autoAssignRemaining(lots = [], players = []) {
  const list = Array.isArray(lots) ? lots : [];
  const stats = playerStats(list, players);
  const open = (Array.isArray(players) ? players : []).filter(
    (p) => (stats[p.id]?.used ?? SLOTS_PER_PLAYER) < SLOTS_PER_PLAYER,
  );
  if (open.length !== 1) return { lots: list.map((l) => ({ ...l })), assignedTo: null, count: 0, changed: false };
  const last = open[0];
  const free = SLOTS_PER_PLAYER - (stats[last.id]?.used ?? 0);
  const pending = [];
  list.forEach((lot, index) => {
    if (!lot?.winner_id) pending.push(index);
  });
  const take = Math.min(free, pending.length);
  if (take <= 0) return { lots: list.map((l) => ({ ...l })), assignedTo: null, count: 0, changed: false };
  const next = list.map((lot) => ({ ...lot }));
  for (let n = 0; n < take; n += 1) {
    const index = pending[n];
    next[index] = { ...next[index], winner_id: last.id, price: 0, auto: true };
  }
  return { lots: next, assignedTo: last.id, count: take, changed: true };
}

/**
 * Live stats of the correction sheet: stats excluding the corrected lot, plus
 * the candidate winner+price applied. Invalid states (over money / over slots)
 * block saving and show the note.
 */
export function fixPreview(lots = [], players = [], { index, winnerId, price } = {}) {
  const excluded = statsExcludingLot(lots, players, index);
  const base = excluded[winnerId] ?? { money: BASE_MONEY, used: 0 };
  const cost = priceOf(price);
  const money = base.money - cost;
  const used = base.used + 1;
  const slotOver = used > SLOTS_PER_PLAYER;
  const moneyOver = money < 0;
  const player = (Array.isArray(players) ? players : []).find((p) => p.id === winnerId);
  const name = player?.name ?? '';
  let warn = '';
  if (slotOver) warn = `${name} ya tiene 4 de 4 lugares.`;
  else if (moneyOver) warn = `${name} tiene máximo $${base.money}: baja el precio.`;
  return {
    excluded,
    base,
    money,
    used,
    slotOver,
    moneyOver,
    warn,
    valid: !slotOver && !moneyOver,
  };
}

/** Recorded lots newest first (used by «Últimos lotes»). */
export function historyEntries(lots = []) {
  const entries = [];
  (Array.isArray(lots) ? lots : []).forEach((lot, index) => {
    if (!lot?.winner_id) return;
    entries.push({
      index,
      name: lot.name,
      winner_id: lot.winner_id,
      price: priceOf(lot.price),
      auto: lot.auto === true,
    });
  });
  return entries.reverse();
}

/**
 * Host reconciliation between the persisted lots and the shared registration
 * rows. Every phone writes/updates its own row (RLS: insert/update own); the
 * newest row per lot wins, so corrections are simply a newer upsert. Removing
 * a lot deletes every row for that index, which the host sees as a lot it had
 * already seen (seenIndices) losing its rows. Auto-assigned lots never have a
 * row and are never treated as removed.
 *
 * Client-side concurrency safeguard (NOT an atomic server guarantee): every
 * candidate row is validated before it is applied. A row with an unknown
 * winner or an out-of-range price is rejected, and a row that would push a
 * winner over $20 spent or over four slots is rejected too, keeping the lot's
 * previous valid value. Competing rows for the same lot are ordered by their
 * timestamp and, on a tie, by player_id / winner_id / price so every phone
 * reaches the same winner regardless of arrival order.
 */
export function reconcileLots({ lots = [], rows = [], seenIndices = [], maxIndex = null, players = [] } = {}) {
  const list = Array.isArray(lots) ? lots : [];
  const seen = new Set(Array.isArray(seenIndices) ? seenIndices : []);
  const knownIds = new Set((Array.isArray(players) ? players : []).map((p) => p?.id).filter(Boolean));
  const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const ordered = (Array.isArray(rows) ? rows : [])
    .filter((row) => row && row.confirmed !== false && Number.isInteger(Number(row.item_index)))
    .map((row) => ({
      row,
      index: Number(row.item_index),
      at: Date.parse(row.created_at ?? '') || 0,
    }))
    .filter(({ index }) => index >= 0 && (maxIndex === null || index < maxIndex))
    .sort((a, b) => {
      if (a.at !== b.at) return a.at - b.at;
      const byPlayer = cmpStr(String(a.row.player_id ?? ''), String(b.row.player_id ?? ''));
      if (byPlayer !== 0) return byPlayer;
      const byWinner = cmpStr(String(a.row.winner_id ?? ''), String(b.row.winner_id ?? ''));
      if (byWinner !== 0) return byWinner;
      return priceOf(a.row.price) - priceOf(b.row.price);
    });

  const latest = new Map();
  for (const entry of ordered) latest.set(entry.index, entry.row);

  const next = list.map((lot, index) => ({ ...lot, index }));
  const registered = [];
  const corrected = [];
  const removed = [];
  const rejected = [];
  let changed = false;

  const winnerIsKnown = (winnerId) =>
    typeof winnerId === 'string' && winnerId && (knownIds.size === 0 || knownIds.has(winnerId));
  const priceIsValid = (value) => {
    const n = priceOf(value);
    return n >= MIN_PRICE && n <= BASE_MONEY;
  };
  // Stats with the candidate applied to `index` (the lot's current assignment
  // is excluded so a correction releases the previous winner's money/slot).
  const statsWithCandidate = (index, winnerId, price) =>
    playerStats(next, players, { excludeIndex: index, override: { winnerId, price } });

  for (let index = 0; index < next.length; index += 1) {
    const lot = next[index];
    const row = latest.get(index);
    if (row) {
      seen.add(index);
      const winnerId = typeof row.winner_id === 'string' && row.winner_id ? row.winner_id : null;
      const price = priceOf(row.price);
      if (!winnerIsKnown(winnerId) || !priceIsValid(price)) {
        rejected.push(index);
        continue;
      }
      if (knownIds.size > 0) {
        const stat = statsWithCandidate(index, winnerId, price)[winnerId];
        if (!stat || stat.money < 0 || stat.used > SLOTS_PER_PLAYER) {
          rejected.push(index);
          continue;
        }
      }
      if (!lot.winner_id) {
        next[index] = { ...lot, winner_id: winnerId, price, auto: false };
        changed = true;
        registered.push(index);
      } else if (lot.winner_id !== winnerId || lot.price !== price || lot.auto) {
        next[index] = { ...lot, winner_id: winnerId, price, auto: false };
        changed = true;
        corrected.push(index);
      }
    } else if (lot.winner_id && !lot.auto && seen.has(index)) {
      next[index] = { ...lot, winner_id: null, price: 0, auto: false };
      changed = true;
      removed.push(index);
    }
  }

  return { lots: next, changed, registered, corrected, removed, rejected, seen: [...seen] };
}

/** Next starter: the player after the latest recorded winner in room order. */
export function starterIndexAfter(lots = [], players = [], order = [], fallback = 0) {
  let lastWinner = null;
  for (const lot of Array.isArray(lots) ? lots : []) {
    if (lot?.winner_id) lastWinner = lot.winner_id;
  }
  if (!lastWinner || !Array.isArray(order) || order.length === 0) return fallback;
  const playerPos = (Array.isArray(players) ? players : []).findIndex((p) => p.id === lastWinner);
  if (playerPos < 0) return fallback;
  const orderPos = order.indexOf(playerPos);
  if (orderPos < 0) return fallback;
  return (orderPos + 1) % order.length;
}

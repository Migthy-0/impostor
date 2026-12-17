import { registerScreen, go, el, topbar, musicButton } from '../../../shared/ui.js';
import { icons } from '../../../shared/icons.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { state, leaveRoom, isRoomDeleted, startRoomHeartbeat, startHostWatch } from '../../../shared/state.js';
import { colorFor } from '../../../shared/avatar.js';
import { initialsFor } from '../../../shared/rooms-list.js';
import { loteriaCards, REVEAL_COUNTDOWN_MS } from '../components/loteria-cards.js';
import { gameIcons } from '../game-icons.js';
import * as uiModule from '../../../shared/ui.js';
import { pageInterval, clearPageInterval, pageTimeout, clearPageTimeout } from '../../../shared/lifecycle.js';
import {
  BASE_MONEY,
  SLOTS_PER_PLAYER,
  MIN_PRICE,
  MAX_FIX_PRICE,
  buildLots,
  normalizeLots,
  currentLotIndex,
  playerStats,
  statsExcludingLot,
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
} from '../game-rules.js';
import '../subasta-game.css';

/** Leave the game through ClientRouter (falls back to a hard exit in tests). */
function goHome() {
  if (typeof uiModule.navigateTo === 'function') return uiModule.navigateTo('/');
  window.location.href = '/';
}

/** True when the phone asks for reduced motion: skip every reveal delay. */
function prefersReducedMotion() {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
    );
  } catch {
    return false;
  }
}

/**
 * Main action of the shared end screen.
 * A local/offline game has nowhere to go but home; in a room the HOST brings
 * everyone back to the lobby (same players, new game) and a guest only shows
 * the waiting state — never leaves the room, never deletes anything.
 * @returns {'home'|'reopen-lobby'|'wait'}
 */
export function endAction({ roomMode, isHost }) {
  if (!roomMode) return 'home';
  return isHost ? 'reopen-lobby' : 'wait';
}

/**
 * What a rooms row (or realtime payload) means while sitting on the end
 * screen: the room returned to the lobby, it vanished, or nothing yet.
 * @returns {'lobby'|'gone'|'stay'}
 */
export function endRoute({ deleted = false, state: roomState } = {}) {
  if (deleted) return 'gone';
  return roomState === 'lobby' ? 'lobby' : 'stay';
}

/** Short wait for a missing/invalid reveal_at before showing the tables anyway. */
const REVEAL_GRACE_MS = 2000;

/** True only when a reveal timestamp parses to a real instant. */
function validRevealAt(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'string' || !value.trim()) return false;
  return Number.isFinite(Date.parse(value));
}

/**
 * Config after a finished Subasta goes back to the lobby: the finished game's
 * data (snapshot, catalog, item count, theme) belongs to ONE game and must not
 * leak into the next one, while the room stays a Subasta room so the lobby
 * offers its setup screen again. Everything else is kept — the players live in
 * their own table, not here, and `recent_catalog` is the repeat-guard list the
 * next catalog is generated against.
 */
export function resetRoomConfig(config) {
  const next = { ...(config ?? {}) };
  for (const key of ['game_state', 'catalog', 'auction_items', 'auction_theme', 'reveal_at']) delete next[key];
  next.game = 'subasta';
  return next;
}

/** Hidden helper that works on real DOM nodes and the Node test stubs. */
function setHidden(node, hidden) {
  if (!node) return;
  node.hidden = Boolean(hidden);
  if (hidden) node.setAttribute?.('hidden', '');
  else node.removeAttribute?.('hidden');
}

/** Two-character initials avatar as in the approved cartelera artboard. */
function avNode(player, cls = 'av') {
  return el(
    'span',
    { class: cls, style: `--av:${colorFor(player?.id ?? '')}`, 'aria-hidden': 'true' },
    initialsFor(player?.name ?? ''),
  );
}

const moneyText = (value) => (value < 0 ? `-$${Math.abs(value)}` : `$${value}`);

function slotsNode(used, { over = false } = {}) {
  const full = used >= SLOTS_PER_PLAYER;
  const filled = Math.min(SLOTS_PER_PLAYER, Math.max(0, used));
  const label = `${used} de ${SLOTS_PER_PLAYER} lugares${
    over ? ', excede el límite' : full ? ', lleno' : ''
  }`;
  return el(
    'span',
    { class: 'slots', role: 'img', 'aria-label': label },
    ...Array.from({ length: SLOTS_PER_PLAYER }, (_, i) =>
      el('span', { class: `slot${i < filled ? ' full' : ''}` }),
    ),
  );
}

/**
 * Rebuild the lots from a legacy snapshot (rooms saved before `lots` existed):
 * match each player's won item names against the catalog.
 */
function lotsFromPlayers(items, players) {
  const lots = buildLots(items);
  const matched = (players ?? []).map(() => new Set());
  lots.forEach((lot, index) => {
    for (let pi = 0; pi < (players ?? []).length; pi += 1) {
      const owned = Array.isArray(players[pi]?.items) ? players[pi].items : [];
      const found = owned.findIndex((it, ii) => !matched[pi].has(ii) && it?.name === lot.name);
      if (found >= 0) {
        matched[pi].add(found);
        const cost = Number(owned[found]?.cost) || 0;
        lots[index] = {
          ...lot,
          winner_id: players[pi].id,
          price: cost,
          auto: cost === 0,
        };
        break;
      }
    }
  });
  return lots;
}

/**
 * Subasta in-game screen (design/estilo-cartelera/05-subasta-en-juego.html,
 * Registro D): the lot ticket carries the theme and the live price, players
 * are big tappable rows under it, ONE tap saves the winner at the live price
 * and auto-advances, with a 5 s undo toast, «Últimos lotes» corrections and
 * the «Mi mesa» table/callout. Room state lives in rooms.config.game_state;
 * subasta_registrations carries each phone's registration/correction, and
 * the HOST mirrors the newest rows into the shared snapshot over Realtime.
 */
registerScreen('subasta-game', ({ roomCode, players, items, theme, demoLots } = {}) => {
  const isRoomMode = !players && !items && state.roomCode;
  // The host is the single writer of the auction board; every other phone in
  // the room only mirrors rooms.config live, with no bidding/editing controls.
  const readOnly = isRoomMode && !state.isHost;
  const code = roomCode ?? state.roomCode ?? 'DEMO';
  const demoTheme = typeof theme === 'string' ? theme : '';

  // Remote shared state (room mode). Local fallback in demo mode.
  let remote = null;
  let gone = false;
  let pollTimer = null;
  let lastSnapJson = null;

  // Registered lots (index = catalog position), authoritative in room mode
  // once the host mirrors the newest registration rows into rooms.config.
  let lots = Array.isArray(demoLots) ? normalizeLots(demoLots, items ?? []) : buildLots(items ?? []);

  let gameState = {
    players: (players ?? []).map((p) => ({
      ...p,
      money: BASE_MONEY,
      items: [],
      slots: SLOTS_PER_PLAYER,
    })),
    order: [...(players ?? []).map((_, i) => i)],
    starterIndex: 0,
  };
  if (!isRoomMode) {
    gameState.players = recomputePlayers(gameState.players, lots);
    gameState.starterIndex = starterIndexAfter(lots, gameState.players, gameState.order, 0);
  }

  // Registro D UI state.
  let livePrice = MIN_PRICE;
  let liveMsg = '';
  let historyOpen = false;
  const fix = { index: -1, winnerId: null, price: MIN_PRICE, confirmOpen: false, trigger: null };
  let currentUndo = null;
  let toastTimer = null;
  let fixUi = null;
  let reconcileBusy = false;
  let reconcileAgain = false;
  let seenRowIndices = new Set();

  const screen = el('div', { class: 'screen subasta-game', 'data-game': 'subasta' });

  // Decorative «Casa de subastas» stage (pure CSS): pleated valance over the
  // stage and the faint columns of the opening. The pedestal under the lot is
  // rendered with the lot itself. All layers are aria-hidden and inert.
  const backdropEl = el(
    'div',
    { class: 'auction-backdrop', 'aria-hidden': 'true' },
    el('div', { class: 'auction-valance', 'aria-hidden': 'true' }),
    el('div', { class: 'auction-stage-frame', 'aria-hidden': 'true' }),
  );

  const itemsOf = () => (isRoomMode ? remote?.items ?? [] : items ?? []);
  const configOf = () => (isRoomMode ? remote?.config ?? state.room?.config ?? {} : {});
  const themeOf = () => configOf()?.auction_theme ?? demoTheme ?? '';
  const pendingLotIndex = () => currentLotIndex(lots);
  const getStarter = () =>
    gameState.players[gameState.order[gameState.starterIndex]] ?? gameState.players[0] ?? null;

  const statusMsg = el('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });

  function stopPolls() {
    if (pollTimer) {
      clearPageInterval(pollTimer);
      pollTimer = null;
    }
  }

  function routeToEnd() {
    gone = true;
    stopPolls();
    const ch = state.channel;
    state.channel = null;
    ch?.unsubscribe?.();
    go('subasta-end', { fromRoom: true });
  }

  function routeHomeGone() {
    gone = true;
    stopPolls();
    const ch = state.channel;
    state.channel = null;
    ch?.unsubscribe?.();
    document.querySelector?.('.gen-overlay')?.remove?.();
    state.notice = 'Quien creó la sala salió de la sala.';
    go('home');
  }

  // ---- Toast with 5 s undo ------------------------------------------------

  const toastTextEl = el('span', { class: 'toast-text' });
  const toastUndoBtn = el(
    'button',
    {
      type: 'button',
      class: 'toast-undo',
      onclick: () => {
        const undo = currentUndo;
        currentUndo = null;
        hideToast();
        if (undo) undo();
      },
    },
    gameIcons.undo('ic'),
    el('span', {}, 'Deshacer'),
  );
  const toastEl = el(
    'div',
    { class: 'toast', role: 'status', 'aria-live': 'polite', hidden: true },
    toastTextEl,
    toastUndoBtn,
  );

  function hideToast() {
    if (toastTimer) {
      clearPageTimeout(toastTimer);
      toastTimer = null;
    }
    currentUndo = null;
    setHidden(toastEl, true);
  }

  function showToast(text, undo) {
    if (toastTimer) clearPageTimeout(toastTimer);
    currentUndo = typeof undo === 'function' ? undo : null;
    toastTextEl.textContent = text;
    setHidden(toastUndoBtn, !currentUndo);
    setHidden(toastEl, false);
    toastTimer = pageTimeout(() => {
      toastTimer = null;
      currentUndo = null;
      setHidden(toastEl, true);
    }, 5000);
    statusMsg.textContent = text;
  }

  // ---- Room persistence ---------------------------------------------------

  const snapshot = () => {
    const idx = pendingLotIndex();
    return {
      item_index: idx >= 0 ? idx : lots.length,
      players: gameState.players.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar ?? null,
        money: p.money,
        items: p.items,
        slots: p.slots ?? SLOTS_PER_PLAYER,
      })),
      order: gameState.order,
      starter_index: gameState.starterIndex,
      lots: lots.map((lot) => ({
        index: lot.index,
        name: lot.name,
        winner_id: lot.winner_id ?? null,
        price: lot.price ?? 0,
        auto: lot.auto === true,
      })),
    };
  };

  function applySnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    lastSnapJson = JSON.stringify(snap);
    gameState.players = (snap.players ?? []).map((p) => ({
      ...p,
      items: Array.isArray(p.items) ? p.items : [],
      slots: Number.isFinite(p.slots) ? p.slots : SLOTS_PER_PLAYER,
    }));
    gameState.order = Array.isArray(snap.order) ? snap.order : gameState.order;
    gameState.starterIndex = Number(snap.starter_index) || 0;
    if (Array.isArray(snap.lots)) {
      lots = normalizeLots(snap.lots, itemsOf());
      gameState.players = recomputePlayers(gameState.players, lots);
    } else {
      lots = lotsFromPlayers(itemsOf(), gameState.players);
      if (lots.some((lot) => lot.winner_id)) {
        gameState.players = recomputePlayers(gameState.players, lots);
      }
    }
    liveMsg = '';
  }

  async function saveRemote(finished = false) {
    if (!isRoomMode) return;
    // The finished save merges into the freshest room row so keys another
    // writer added after this phone mounted survive, and reveal_at is written
    // exactly once by the host (only when it is still absent).
    let freshConfig = {};
    if (finished) {
      const { data: fresh } = await supabase
        .from('rooms')
        .select('config')
        .eq('id', code)
        .maybeSingle();
      if (fresh?.config && typeof fresh.config === 'object') freshConfig = fresh.config;
    }
    const base = {
      ...(state.room?.config ?? {}),
      ...(remote?.config ?? {}),
      ...freshConfig,
    };
    if (!base.catalog?.length && remote?.items?.length) base.catalog = remote.items;
    const config = { ...base, game_state: snapshot() };
    if (finished && state.isHost && (config.reveal_at === undefined || config.reveal_at === null)) {
      config.reveal_at = new Date(Date.now() + REVEAL_COUNTDOWN_MS).toISOString();
    }
    const patch = { config };
    if (finished) patch.state = 'result';
    const { error } = await supabase.from('rooms').update(patch).eq('id', code);
    if (error) console.error('subasta save', error.message);
    const knownItems = itemsOf();
    remote = { items: knownItems, config: { ...base, ...config } };
    lastSnapJson = JSON.stringify(config.game_state);
  }

  /** Host-only item-clear RPC: removes every phone's row for one lot. */
  async function clearItemRegistrations(index) {
    if (!isRoomMode) return true;
    if (!state.isHost) return false;
    const { error } = await supabase.rpc('subasta_clear_item', {
      p_code: code,
      p_item_index: index,
    });
    if (error) {
      console.error('subasta clear item', error.message);
      return false;
    }
    return true;
  }

  async function clearAllRegistrations() {
    if (!isRoomMode || !state.isHost) return;
    const { data: rows, error: readError } = await supabase
      .from('subasta_registrations')
      .select('item_index')
      .eq('room_code', code);
    if (readError) {
      console.error('subasta read registrations', readError.message);
      return;
    }
    const indices = [
      ...new Set(
        (Array.isArray(rows) ? rows : [])
          .map((row) => Number(row?.item_index))
          .filter((index) => Number.isInteger(index) && index >= 0),
      ),
    ];
    for (const index of indices) {
      if (!(await clearItemRegistrations(index))) return;
    }
  }

  async function writeRegistration(index, winnerId, price) {
    if (!isRoomMode) return true;
    // Only the host registers/corrects lots; a guest never writes.
    if (!state.isHost) return false;
    const { error } = await supabase
      .from('subasta_registrations')
      .upsert({
        room_code: code,
        item_index: index,
        player_id: state.playerId,
        winner_id: winnerId,
        price,
        confirmed: true,
        created_at: new Date().toISOString(),
      });
    if (error) {
      console.error('subasta register', error.message);
      return false;
    }
    return true;
  }

  async function removeOwnRegistration(index) {
    if (!isRoomMode) return true;
    if (!state.isHost) return false;
    const { error } = await supabase
      .from('subasta_registrations')
      .delete()
      .eq('room_code', code)
      .eq('item_index', index)
      .eq('player_id', state.playerId);
    if (error) {
      console.error('subasta remove registration', error.message);
      return false;
    }
    return true;
  }

  /** Visible conflict note for rows the host rejected (invalid/over-budget). */
  function rejectionNote(result) {
    const rejected = Array.isArray(result?.rejected) ? result.rejected : [];
    if (rejected.length === 0) return '';
    const names = rejected
      .map((i) => lots[i]?.name ?? `Lote ${i + 1}`)
      .filter(Boolean);
    return `Registro en conflicto descartado: ${names.join(', ')}.`;
  }

  /** True when reconcile demonstrably did not land the host's own write. */
  function hostWriteRejected(outcome, index, winnerId, price) {
    if (!outcome || !Array.isArray(outcome.rejected)) return false; // reconcile did not run
    if (outcome.rejected.includes(index)) return true;
    return lots[index]?.winner_id !== winnerId || lots[index]?.price !== price;
  }

  async function reconcileOnce() {
    const { data: rows, error } = await supabase
      .from('subasta_registrations')
      .select('item_index, player_id, winner_id, price, confirmed, created_at')
      .eq('room_code', code)
      .order('created_at', { ascending: true });
    if (error || !Array.isArray(rows)) return { changed: false, finished: false };
    const result = reconcileLots({
      lots,
      rows,
      seenIndices: [...seenRowIndices],
      maxIndex: Math.max(itemsOf().length, lots.length),
      players: gameState.players,
    });
    seenRowIndices = new Set(result.seen);

    const note = rejectionNote(result);
    if (note) {
      liveMsg = note;
      statusMsg.textContent = note;
    }

    if (!result.changed) {
      if (note) render();
      return { changed: false, finished: false, ...result };
    }

    let nextLots = result.lots;
    let autoInfo = null;
    if (result.registered.length > 0) {
      const auto = autoAssignRemaining(nextLots, gameState.players);
      if (auto.changed) {
        nextLots = auto.lots;
        autoInfo = auto;
      }
    }
    lots = nextLots;
    gameState.players = recomputePlayers(gameState.players, lots);
    gameState.starterIndex = starterIndexAfter(
      lots,
      gameState.players,
      gameState.order,
      gameState.starterIndex,
    );
    if (!note) liveMsg = '';
    const finished = isFinished(lots, gameState.players);
    if (finished) {
      await saveRemote(true);
      routeToEnd();
      return { changed: true, finished: true, autoInfo, ...result };
    }
    await saveRemote(false);
    render();
    if (fix.index >= 0) updateFixSheet();
    return { changed: true, finished: false, autoInfo, ...result };
  }

  async function reconcileRegistrations() {
    if (gone || !isRoomMode || !state.isHost) return { changed: false, finished: false };
    if (reconcileBusy) {
      reconcileAgain = true;
      return { changed: false, finished: false };
    }
    reconcileBusy = true;
    let outcome = { changed: false, finished: false };
    try {
      do {
        reconcileAgain = false;
        outcome = await reconcileOnce();
      } while (reconcileAgain && !gone);
    } finally {
      reconcileBusy = false;
    }
    return outcome;
  }

  const pollRegistrations = async () => {
    if (gone) {
      stopPolls();
      return;
    }
    await reconcileRegistrations();
  };

  const pollRoom = async () => {
    if (gone) {
      stopPolls();
      return;
    }
    const { data: row } = await supabase
      .from('rooms')
      .select('state, config')
      .eq('id', code)
      .maybeSingle();
    if (!row) {
      routeHomeGone();
      return;
    }
    if (row.state === 'result') {
      routeToEnd();
      return;
    }
    if (row.state === 'lobby') {
      gone = true;
      stopPolls();
      const ch = state.channel;
      state.channel = null;
      ch?.unsubscribe?.();
      go('lobby');
      return;
    }
    const snap = row.config?.game_state;
    if (!snap || row.state !== 'playing') return;
    if (JSON.stringify(snap) === lastSnapJson) return;
    remote = { items: row.config?.catalog ?? remote?.items ?? [], config: row.config };
    applySnapshot(snap);
    render();
    if (fix.index >= 0) updateFixSheet();
  };

  function startRealtime() {
    let channel = null;
    try {
      channel = freshChannel(`subasta:${code}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
          (payload) => {
            if (gone) return;
            if (isRoomDeleted(payload)) {
              routeHomeGone();
              return;
            }
            const row = payload.new;
            if (!row) return;
            remote = {
              items: row.config?.catalog ?? remote?.items ?? [],
              config: row.config,
            };
            if (row.state === 'result') {
              routeToEnd();
              return;
            }
            if (row.state === 'lobby') {
              gone = true;
              stopPolls();
              channel?.unsubscribe?.();
              if (state.channel === channel) state.channel = null;
              go('lobby');
              return;
            }
            if (row.state === 'playing') {
              const snap = row.config?.game_state;
              if (!snap) {
                render();
                return;
              }
              if (JSON.stringify(snap) === lastSnapJson) return;
              applySnapshot(snap);
              render();
              if (fix.index >= 0) updateFixSheet();
            }
          },
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'subasta_registrations', filter: `room_code=eq.${code}` },
          () => {
            if (gone) return;
            if (state.isHost) reconcileRegistrations();
            else pollRoom();
          },
        )
        .subscribe();
      state.channel = channel;
    } catch (err) {
      console.error('subasta realtime subscribe:', err?.message ?? err);
    }
    if (state.isHost) {
      startRoomHeartbeat(code);
    } else {
      startHostWatch(code, () => {
        if (gone) return;
        gone = true;
        stopPolls();
        channel?.unsubscribe?.();
        if (state.channel) state.channel = null;
        state.notice = 'Quien creó la sala salió de la sala.';
        document.querySelector?.('.gen-overlay')?.remove?.();
        leaveRoom().finally(() => go('home'));
      });
    }
    stopPolls();
    pollTimer = pageInterval(
      state.isHost ? pollRegistrations : pollRoom,
      state.isHost ? 4000 : 6000,
    );
  }

  // ---- Local/demo game over ----------------------------------------------

  const showLocalGameOver = () => {
    const actions = el(
      'div',
      { class: 'end-actions' },
      el(
        'button',
        {
          class: 'btn primary',
          onclick: () => {
            if (isRoomMode) {
              saveRemote(true).then(() => {
                routeToEnd();
              });
            } else {
              goHome();
            }
          },
        },
        'Volver al inicio',
      ),
    );
    screen.replaceChildren(
      backdropEl,
      topbar(() => {
        goHome();
      }, 'Juegos', icons.arrowLeft),
      loteriaCards(gameState.players, [], {
        revealAt: new Date(Date.now() + REVEAL_COUNTDOWN_MS).toISOString(),
        reducedMotion: prefersReducedMotion(),
        schedule: pageTimeout,
        cancel: clearPageTimeout,
        actions,
      }),
    );
  };

  // ---- Registro D: save / undo / correction -------------------------------

  async function saveTap(index, player, price) {
    if (readOnly) return;
    const itemName = lots[index]?.name ?? itemsOf()[index]?.name ?? '';
    const beforePrice = price;
    if (!isRoomMode) {
      const beforeLots = lots.map((lot) => ({ ...lot }));
      const beforePlayers = gameState.players.map((p) => ({
        ...p,
        items: (p.items ?? []).map((it) => ({ ...it })),
      }));
      let nextLots = applyLot(lots, index, player.id, price);
      const auto = autoAssignRemaining(nextLots, gameState.players);
      if (auto.changed) nextLots = auto.lots;
      lots = nextLots;
      gameState.players = recomputePlayers(gameState.players, lots);
      gameState.starterIndex = starterIndexAfter(
        lots,
        gameState.players,
        gameState.order,
        gameState.starterIndex,
      );
      livePrice = MIN_PRICE;
      liveMsg = '';
      if (isFinished(lots, gameState.players)) {
        showLocalGameOver();
        return;
      }
      render();
      showToast(`${itemName} → ${player.name} por $${price} ·`, async () => {
        lots = beforeLots;
        gameState.players = beforePlayers;
        livePrice = beforePrice;
        render();
      });
      return;
    }

    const ok = await writeRegistration(index, player.id, price);
    if (!ok) {
      liveMsg = 'No se pudo guardar. Intenta de nuevo.';
      render();
      return;
    }
    livePrice = MIN_PRICE;
    liveMsg = '';
    if (state.isHost) {
      const outcome = await reconcileRegistrations();
      if (gone) return;
      if (hostWriteRejected(outcome, index, player.id, price)) {
        liveMsg = 'No quedó guardado: este registro se descartó por conflicto.';
        statusMsg.textContent = liveMsg;
        render();
        return;
      }
    } else {
      render();
    }
    if (isFinished(lots, gameState.players)) return;
    showToast(`${itemName} → ${player.name} por $${price} ·`, async () => {
      livePrice = beforePrice;
      await removeOwnRegistration(index);
      if (state.isHost) await reconcileRegistrations();
      else render();
    });
  }

  async function tapPlayer(player) {
    if (readOnly || isFinished(lots, gameState.players)) return;
    const stats = playerStats(lots, gameState.players);
    if (blockedReason(stats, player.id)) return;
    const index = pendingLotIndex();
    if (index < 0) return;
    const price = Math.max(MIN_PRICE, livePrice);
    const msg = liveBlockMessage(player, stats[player.id], price);
    if (msg) {
      liveMsg = msg;
      render();
      statusMsg.textContent = msg;
      return;
    }
    liveMsg = '';
    await saveTap(index, player, price);
  }

  function stepLive(delta) {
    if (readOnly) return;
    const stats = playerStats(lots, gameState.players);
    const max = maxLivePrice(stats);
    const next = Math.max(MIN_PRICE, Math.min(max, livePrice + delta));
    if (next === livePrice) return;
    livePrice = next;
    liveMsg = '';
    render();
  }

  function openFix(index) {
    if (readOnly) return;
    const lot = lots[index];
    if (!lot || !lot.winner_id) return;
    if (isFinished(lots, gameState.players) || currentLotIndex(lots) === -1) return;
    fix.index = index;
    fix.winnerId = lot.winner_id;
    fix.price = Math.max(MIN_PRICE, Math.min(MAX_FIX_PRICE, lot.price || MIN_PRICE));
    fix.confirmOpen = false;
    fix.trigger = typeof document !== 'undefined' ? document.activeElement : null;
    updateFixSheet();
    setHidden(fixUi.layer, false);
    fixUi.selectedChip?.focus?.();
  }

  function closeFix() {
    const trigger = fix.trigger;
    fix.index = -1;
    fix.winnerId = null;
    fix.price = MIN_PRICE;
    fix.confirmOpen = false;
    fix.trigger = null;
    if (fixUi) setHidden(fixUi.layer, true);
    render();
    if (trigger && typeof document !== 'undefined' && document.body?.contains?.(trigger)) {
      trigger.focus?.();
    }
  }

  /** Visible, in-sheet feedback for a rejected write (RLS/network failure). */
  function showFixError(message) {
    if (!fixUi?.error) return;
    fixUi.error.textContent = message;
    setHidden(fixUi.error, false);
  }

  function updateFixSheet() {
    if (!fixUi || fix.index < 0) return;
    const lot = lots[fix.index];
    if (!lot) return;
    if (fixUi.error) setHidden(fixUi.error, true);
    fixUi.title.textContent = `Corregir lote: ${lot.name}`;
    const excluded = statsExcludingLot(lots, gameState.players, fix.index);
    fixUi.selectedChip = null;
    fixUi.chips.replaceChildren(
      ...gameState.players.map((p) => {
        const st = excluded[p.id] ?? { money: BASE_MONEY, used: 0 };
        const full = st.used >= SLOTS_PER_PLAYER;
        const broke = st.money < MIN_PRICE;
        const reason = full ? '(lleno)' : broke ? '(sin dinero)' : '';
        const selected = fix.winnerId === p.id;
        const chip = el(
          'button',
          {
            type: 'button',
            class: 'player-chip',
            'data-player': p.id,
            'aria-pressed': selected ? 'true' : 'false',
            disabled: full || broke,
            onclick: () => {
              if (full || broke || fix.index < 0) return;
              fix.winnerId = p.id;
              fix.confirmOpen = false;
              updateFixSheet();
              fixUi?.selectedChip?.focus?.();
            },
          },
          avNode(p, 'av av-xs'),
          el('span', {}, p.name),
          el('span', { class: 'player-chip-full', hidden: !reason }, reason),
        );
        if (selected) fixUi.selectedChip = chip;
        return chip;
      }),
    );

    fixUi.value.textContent = `$${fix.price}`;
    fixUi.minus.disabled = fix.price <= MIN_PRICE;
    fixUi.plus.disabled = fix.price >= MAX_FIX_PRICE;

    const preview = fixPreview(lots, gameState.players, {
      index: fix.index,
      winnerId: fix.winnerId,
      price: fix.price,
    });
    fixUi.money.textContent = moneyText(preview.money);
    fixUi.money.classList.toggle('is-over', preview.moneyOver);
    fixUi.slotCount.textContent = `${preview.used} de ${SLOTS_PER_PLAYER}`;
    fixUi.slotCount.classList.toggle('is-over', preview.slotOver);
    fixUi.slots.setAttribute(
      'aria-label',
      `${preview.used} de ${SLOTS_PER_PLAYER} lugares${
        preview.slotOver ? ', excede el límite' : preview.used === SLOTS_PER_PLAYER ? ', lleno' : ''
      }`,
    );
    fixUi.slots.replaceChildren(
      ...Array.from({ length: SLOTS_PER_PLAYER }, (_, i) =>
        el('span', { class: `slot${i < Math.min(SLOTS_PER_PLAYER, preview.used) ? ' full' : ''}` }),
      ),
    );
    fixUi.warn.textContent = preview.warn;
    setHidden(fixUi.warn, !preview.warn);
    fixUi.save.disabled = !preview.valid;
    setHidden(fixUi.confirm, !fix.confirmOpen);
    setHidden(fixUi.remove, fix.confirmOpen);
    fixUi.confirmText.textContent = `¿Quitar el registro de ${lot.name}? El lote vuelve a pendientes.`;
  }

  async function saveFix() {
    if (readOnly || fix.index < 0) return;
    const index = fix.index;
    const winnerId = fix.winnerId;
    const price = fix.price;
    const preview = fixPreview(lots, gameState.players, { index, winnerId, price });
    if (!preview.valid) {
      updateFixSheet();
      return;
    }
    const lot = lots[index];
    const itemName = lot?.name ?? '';
    const winner = gameState.players.find((p) => p.id === winnerId);
    const winnerName = winner?.name ?? '';

    if (!isRoomMode) {
      fix.index = -1;
      fix.confirmOpen = false;
      setHidden(fixUi.layer, true);
      lots = applyLot(lots, index, winnerId, price);
      gameState.players = recomputePlayers(gameState.players, lots);
      gameState.starterIndex = starterIndexAfter(
        lots,
        gameState.players,
        gameState.order,
        gameState.starterIndex,
      );
      liveMsg = '';
      render();
      showToast(`Lote corregido: ${itemName} → ${winnerName} por $${price}`, null);
      return;
    }

    // Keep the sheet open until the write is accepted: a rejected write must
    // leave the user's correction intact with visible feedback.
    const ok = await writeRegistration(index, winnerId, price);
    if (!ok) {
      showFixError('No se pudo guardar. Intenta de nuevo.');
      return;
    }
    if (state.isHost) {
      const outcome = await reconcileRegistrations();
      if (gone) return;
      if (hostWriteRejected(outcome, index, winnerId, price)) {
        showFixError('No se pudo guardar: el cambio se descartó por conflicto.');
        return; // keep the sheet open
      }
    }
    fix.index = -1;
    fix.confirmOpen = false;
    setHidden(fixUi.layer, true);
    if (!state.isHost) render();
    showToast(`Lote corregido: ${itemName} → ${winnerName} por $${price}`, null);
  }

  async function quitFix() {
    if (readOnly || fix.index < 0) return;
    const index = fix.index;
    const itemName = lots[index]?.name ?? '';
    const beforeCurrent = currentLotIndex(lots);

    if (!isRoomMode) {
      fix.index = -1;
      fix.confirmOpen = false;
      setHidden(fixUi.layer, true);
      lots = clearLot(lots, index);
      gameState.players = recomputePlayers(gameState.players, lots);
      gameState.starterIndex = starterIndexAfter(
        lots,
        gameState.players,
        gameState.order,
        gameState.starterIndex,
      );
      if (currentLotIndex(lots) !== beforeCurrent) livePrice = MIN_PRICE;
      liveMsg = '';
      render();
      showToast(`Registro quitado: ${itemName} vuelve a pendientes`, null);
      return;
    }

    // Keep the sheet open (and its confirm state) when the delete is rejected.
    // The host clears every phone's rows for the lot through the scoped RPC;
    // anyone else can only delete their own row (RLS enforces the same rule).
    const ok = state.isHost
      ? await clearItemRegistrations(index)
      : await removeOwnRegistration(index);
    if (!ok) {
      showFixError('No se pudo guardar. Intenta de nuevo.');
      return;
    }
    fix.index = -1;
    fix.confirmOpen = false;
    setHidden(fixUi.layer, true);
    if (state.isHost) await reconcileRegistrations();
    if (gone) return;
    if (currentLotIndex(lots) !== beforeCurrent) livePrice = MIN_PRICE;
    if (!state.isHost) render();
    showToast(`Registro quitado: ${itemName} vuelve a pendientes`, null);
  }

  // ---- Correction sheet (built once, updated live) ------------------------

  function buildFixSheet() {
    const title = el('h2', { class: 'sheet-title fix-title', id: 'fix-title' });
    const chips = el('div', {
      class: 'player-chips fix-chips',
      id: 'fix-chips',
      role: 'group',
      'aria-labelledby': 'fix-chips-label',
    });
    const minus = el(
      'button',
      {
        type: 'button',
        class: 'step-btn minus',
        id: 'fix-minus',
        'aria-label': 'Restar 1 al precio',
        onclick: () => {
          if (fix.index < 0 || fix.price <= MIN_PRICE) return;
          fix.price -= 1;
          fix.confirmOpen = false;
          updateFixSheet();
        },
      },
      '−',
    );
    const value = el('span', { class: 'step-value fix-value', id: 'fix-value', 'aria-live': 'polite' });
    const plus = el(
      'button',
      {
        type: 'button',
        class: 'step-btn',
        id: 'fix-plus',
        'aria-label': 'Sumar 1 al precio',
        onclick: () => {
          if (fix.index < 0 || fix.price >= MAX_FIX_PRICE) return;
          fix.price += 1;
          fix.confirmOpen = false;
          updateFixSheet();
        },
      },
      '+',
    );
    const slots = el('span', { class: 'slots', id: 'fix-slots', role: 'img' });
    const slotCount = el('span', { class: 'fix-slot-count', id: 'fix-slot-count' });
    const money = el('strong', { class: 'fix-money', id: 'fix-money' });
    const warn = el('p', {
      class: 'fix-warn',
      id: 'fix-warn',
      role: 'status',
      'aria-live': 'polite',
      hidden: true,
    });
    const error = el('p', {
      class: 'fix-error',
      id: 'fix-error',
      role: 'status',
      'aria-live': 'polite',
      hidden: true,
    });
    const save = el(
      'button',
      { type: 'button', class: 'btn primary fix-save', id: 'fix-save', onclick: saveFix },
      icons.check('ic'),
      el('span', {}, 'Guardar cambio'),
    );
    const confirmText = el('p', { class: 'fix-confirm-text', id: 'fix-confirm-text' });
    const confirm = el(
      'div',
      { class: 'fix-confirm', id: 'fix-confirm', hidden: true },
      confirmText,
      el(
        'div',
        { class: 'fix-confirm-actions' },
        el(
          'button',
          {
            type: 'button',
            class: 'btn fix-cancel',
            id: 'fix-cancel',
            onclick: () => {
              fix.confirmOpen = false;
              updateFixSheet();
            },
          },
          'Cancelar',
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'btn fix-confirm-yes',
            id: 'fix-confirm-yes',
            onclick: quitFix,
          },
          'Sí, quitar',
        ),
      ),
    );
    const remove = el(
      'button',
      {
        type: 'button',
        class: 'fix-remove',
        id: 'fix-remove-btn',
        onclick: () => {
          if (fix.index < 0) return;
          fix.confirmOpen = true;
          updateFixSheet();
        },
      },
      gameIcons.undo('ic'),
      el('span', {}, 'Quitar registro'),
    );
    const layer = el(
      'div',
      {
        class: 'sheet-layer',
        id: 'fix-layer',
        hidden: true,
        onclick: (event) => {
          if (event?.target === layer) closeFix();
        },
      },
      el(
        'div',
        {
          class: 'sheet fix-sheet',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'fix-title',
        },
        el('span', { class: 'sheet-grab', 'aria-hidden': 'true' }),
        el(
          'div',
          { class: 'fix-head' },
          el(
            'div',
            { class: 'fix-head-txt' },
            el('p', { class: 'sheet-kicker' }, 'Corrección'),
            title,
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'kp-close',
              'aria-label': 'Cerrar corrección',
              onclick: closeFix,
            },
            gameIcons.close('ic'),
          ),
        ),
        el(
          'div',
          { class: 'fix-block' },
          el('p', { class: 'register-label fix-label', id: 'fix-chips-label' }, 'Se lo quedó'),
          chips,
        ),
        el(
          'div',
          { class: 'fix-block' },
          el('p', { class: 'register-label fix-label', id: 'fix-price-label' }, 'Precio'),
          el(
            'div',
            { class: 'price-stepper fix-stepper', role: 'group', 'aria-labelledby': 'fix-price-label' },
            minus,
            value,
            plus,
          ),
          el(
            'div',
            { class: 'fix-stats', id: 'fix-stats', 'aria-live': 'polite' },
            el(
              'span',
              { class: 'fix-stat' },
              el('span', { class: 'mr-lab' }, 'Le queda'),
              money,
            ),
            el(
              'span',
              { class: 'fix-stat' },
              el('span', { class: 'mr-lab' }, 'Lugares'),
              slots,
              slotCount,
            ),
          ),
          warn,
          error,
        ),
        save,
        remove,
        confirm,
      ),
    );
    fixUi = { title, chips, minus, value, plus, slots, slotCount, money, warn, error, save, remove, confirm, confirmText, layer, selectedChip: null };
  }

  // ---- Rendering ----------------------------------------------------------

  function themeChip(compact = true) {
    return el(
      'div',
      { class: `theme${compact ? ' theme--compact' : ''}`, role: 'group', 'aria-label': 'Tema de la subasta' },
      el('span', { class: 'theme-ic', 'aria-hidden': 'true' }, icons.tags('ic')),
      el(
        'span',
        { class: 'theme-txt' },
        el('span', { class: 'theme-lab' }, 'Tema'),
        el('span', { class: 'theme-name' }, themeOf() || 'Sin tema'),
      ),
    );
  }

  function renderLoteHead(index) {
    const num = index + 1;
    const total = lots.length;
    return el(
      'section',
      { class: 'lote-head', 'aria-labelledby': 'titulo-lote' },
      el('h1', { class: 'sr-only', id: 'titulo-lote' }, 'Subasta en juego'),
      el(
        'p',
        { class: 'lote-tema' },
        el('span', { class: 'lote-tema__lab' }, 'Tema'),
        el('span', { class: 'lote-tema__name' }, themeOf() || 'Sin tema'),
      ),
      el(
        'span',
        { class: 'lote-progress', 'aria-label': `Lote ${num} de ${total}` },
        el('span', { class: 'lote-progress__num' }, String(num)),
        el('span', { class: 'lote-progress__label' }, `de ${total}`),
      ),
    );
  }

  function renderLotTicket(lot, starter, maxPrice, guestView = false) {
    const minusDisabled = livePrice <= MIN_PRICE;
    const plusDisabled = livePrice >= maxPrice;
    return el(
      'div',
      { class: 'lot-stage' },
      el('div', { class: 'auction-plinth', 'aria-hidden': 'true' }),
      el(
        'section',
        { class: 'lote lote--d', 'aria-labelledby': 'item-name' },
        el('span', { class: 'lote-band', 'aria-hidden': 'true' }),
        el(
          'div',
          { class: 'lote-main' },
          el(
            'div',
            { class: 'lote-top' },
            el('span', { class: 't-badge' }, icons.gavel('ic'), 'Subasta'),
            el(
              'span',
              { class: 't-state t-state--open' },
              el('span', { class: 'state-dot', 'aria-hidden': 'true' }),
              'En juego',
            ),
          ),
          el('h2', { class: 'item-name', id: 'item-name' }, lot?.name ?? '—'),
          guestView
            ? null
            : el(
                'div',
                { class: 'live-price', role: 'group', 'aria-label': 'Precio actual' },
                el(
                  'div',
                  { class: 'live-controls' },
                  el(
                    'button',
                    {
                      type: 'button',
                      class: 'inline-step minus',
                      'aria-label': 'Restar 1 al precio vivo',
                      disabled: minusDisabled,
                      onclick: () => stepLive(-1),
                    },
                    '−',
                  ),
                  el('span', { class: 'live-value', 'aria-live': 'polite' }, `$${livePrice}`),
                  el(
                    'button',
                    {
                      type: 'button',
                      class: 'inline-step',
                      'aria-label': 'Sumar 1 al precio vivo',
                      disabled: plusDisabled,
                      onclick: () => stepLive(1),
                    },
                    '+',
                  ),
                ),
                el(
                  'p',
                  { class: 'live-msg', role: 'status', 'aria-live': 'polite' },
                  liveMsg,
                ),
              ),
        ),
        el(
          'div',
          { class: 'lote-stub' },
          el('span', { class: 'stub-gavel', 'aria-hidden': 'true' }, icons.gavel('ic')),
          el('span', { class: 'stub-label' }, 'Arranca con'),
          el('span', { class: 'stub-name' }, starter?.name ?? '—'),
        ),
      ),
    );
  }

  function renderTargetList(stats) {
    return el(
      'section',
      { class: 'lista d-pick', 'aria-labelledby': 'mesa-d-title' },
      el(
        'h2',
        { class: 'lista-title', id: 'mesa-d-title' },
        readOnly ? 'Jugadores' : 'Toca al ganador',
      ),
      readOnly
        ? el('p', { class: 'ro-hint' }, 'Quien creó la sala anota quién se queda cada lote')
        : null,
      el(
        'ul',
        { class: readOnly ? 'target-list ro-list' : 'target-list' },
        ...gameState.players.map((p) => {
          const st = stats[p.id] ?? { money: BASE_MONEY, used: 0 };
          const reason = blockedReason(stats, p.id);
          const disabled = reason !== '';
          const head = el(
            'span',
            { class: 'mr-head' },
            avNode(p),
            el(
              'span',
              { class: 'mr-id' },
              el('span', { class: 'mr-name' }, p.name),
              slotsNode(st.used),
              el('span', { class: 'target-state', hidden: !reason }, reason),
            ),
            el(
              'span',
              { class: 'mr-cash' },
              el(
                'span',
                { class: 'mr-left' },
                el('span', { class: 'mr-lab' }, 'Le queda'),
                el('strong', { class: st.money < 0 ? 'is-over' : '' }, moneyText(st.money)),
              ),
              el('span', { class: 'd-max' }, `Máx $${Math.max(0, st.money)}`),
            ),
          );
          if (readOnly) {
            return el('li', {}, el('div', { class: 'ro-row', 'data-player': p.id }, head));
          }
          return el(
            'li',
            {},
            el(
              'button',
              {
                type: 'button',
                class: 'target-row',
                'data-player': p.id,
                'aria-pressed': 'false',
                disabled,
                onclick: () => tapPlayer(p),
              },
              head,
            ),
          );
        }),
      ),
    );
  }

  function renderHistory(finished) {
    const entries = historyEntries(lots);
    const visible = historyOpen ? entries : entries.slice(0, 3);
    const tooMany = entries.length > 3;
    return el(
      'section',
      { class: 'lista d-history', 'aria-labelledby': 'hist-d-title' },
      el(
        'div',
        { class: 'hist-head' },
        el('h2', { class: 'lista-title', id: 'hist-d-title' }, 'Últimos lotes'),
        tooMany
          ? el(
              'button',
              {
                type: 'button',
                class: 'hist-toggle',
                'aria-expanded': historyOpen ? 'true' : 'false',
                'aria-controls': 'hist-list',
                onclick: () => {
                  historyOpen = !historyOpen;
                  render();
                },
              },
              el('span', {}, historyOpen ? 'Ver menos' : `Ver todos (${entries.length})`),
              gameIcons.chevronDown('ic'),
            )
          : null,
      ),
      el(
        'ul',
        { class: 'hist-list', id: 'hist-list' },
        ...(visible.length === 0
          ? [el('li', { class: 'hist-empty' }, 'Todavía no hay lotes anotados.')]
          : visible.map((entry) => {
              const winner = gameState.players.find((p) => p.id === entry.winner_id);
              return el(
                'li',
                { class: readOnly ? 'hist-row hist-row--readonly' : 'hist-row' },
                el(
                  'span',
                  { class: 'hist-info' },
                  el('span', { class: 'hist-item' }, entry.name),
                  el('span', { class: 'hist-dot', 'aria-hidden': 'true' }, '·'),
                  el(
                    'span',
                    { class: 'hist-winner' },
                    winner ? avNode(winner, 'av av-xs') : null,
                    winner?.name ?? '—',
                  ),
                  el('span', { class: 'hist-dot', 'aria-hidden': 'true' }, '·'),
                  el('span', { class: 'hist-price' }, `$${entry.price}`),
                ),
                readOnly
                  ? null
                  : el(
                      'button',
                      {
                        type: 'button',
                        class: 'hist-fix',
                        'data-lot': String(entry.index),
                        'aria-label': `Corregir lote ${entry.name}`,
                        disabled: finished || entry.auto,
                        title: finished ? 'La subasta ya terminó' : '',
                        onclick: () => openFix(entry.index),
                      },
                      icons.edit('ic'),
                      el('span', {}, 'Corregir'),
                    ),
              );
            })),
      ),
      readOnly
        ? null
        : el('p', { class: 'hist-hint' }, 'Corrige o quita lotes hasta que termine la subasta.'),
    );
  }

  function renderMesaHead(stats) {
    const fullCount = gameState.players.filter(
      (p) => (stats[p.id]?.used ?? 0) >= SLOTS_PER_PLAYER,
    ).length;
    const total = gameState.players.length;
    return el(
      'section',
      { class: 'head', 'aria-labelledby': 'titulo-mesa' },
      el('span', { class: 'kicker' }, 'Mi mesa'),
      el(
        'div',
        { class: 'head-row' },
        el('h1', { class: 'heading', id: 'titulo-mesa' }, 'Sin ', el('br'), 'subasta'),
        el(
          'span',
          { class: 'stamp stamp--win', 'aria-label': `${fullCount} de ${total} mesas llenas` },
          el('span', { class: 'stamp-num' }, `${fullCount}/${total}`),
          el('span', { class: 'stamp-label' }, 'llenas'),
        ),
      ),
    );
  }

  function renderAutoCard() {
    const autoLots = lots.filter((lot) => lot.auto && lot.winner_id);
    if (autoLots.length === 0) return null;
    const last = autoLots[autoLots.length - 1];
    const player = gameState.players.find((p) => p.id === last.winner_id);
    if (!player) return null;
    return el(
      'section',
      { class: 'auto-card', 'aria-label': `Lo que le tocó a ${player.name}` },
      el(
        'div',
        { class: 'auto-head' },
        avNode(player),
        el(
          'span',
          { class: 'auto-who' },
          el('span', { class: 'mr-lab' }, 'Le tocó'),
          el('strong', {}, player.name),
        ),
        el(
          'span',
          { class: 'auto-price' },
          el('span', { class: 'mr-lab' }, 'Le costó'),
          el('strong', {}, '$0'),
        ),
      ),
    );
  }

  function renderMesaList(stats) {
    const starter = getStarter();
    return el(
      'section',
      { class: 'lista', 'aria-label': 'Jugadores, lugares y dinero' },
      el(
        'h2',
        { class: 'lista-title' },
        `La mesa · ${gameState.players.length} ${gameState.players.length === 1 ? 'jugador' : 'jugadores'}`,
      ),
      el(
        'ul',
        { class: 'mesa' },
        ...gameState.players.map((p) => {
          const st = stats[p.id] ?? { money: BASE_MONEY, used: 0 };
          const spent = BASE_MONEY - st.money;
          const won = lots.filter((lot) => lot.winner_id === p.id);
          return el(
            'li',
            { class: `mesa-row${starter && p.id === starter.id ? ' is-starter' : ''}` },
            el(
              'div',
              { class: 'mr-head' },
              avNode(p),
              el(
                'div',
                { class: 'mr-id' },
                el('span', { class: 'mr-name' }, p.name),
                slotsNode(st.used),
              ),
              el(
                'div',
                { class: 'mr-cash' },
                el(
                  'span',
                  { class: 'mr-left' },
                  el('span', { class: 'mr-lab' }, 'Le queda'),
                  el('strong', { class: st.money < 0 ? 'is-over' : '' }, moneyText(st.money)),
                ),
                el(
                  'span',
                  { class: `mr-spent${spent === 0 ? ' zero' : ''}` },
                  `Gastó $${spent}`,
                ),
              ),
            ),
            el(
              'div',
              { class: 'mr-items' },
              el('span', { class: 'mr-lab' }, 'Se llevó'),
              ...(won.length > 0
                ? won.map((lot) =>
                    el(
                      'span',
                      { class: `mini${lot.auto ? ' mini--auto' : ''}` },
                      lot.name,
                      lot.auto ? el('b', {}, ' $0') : null,
                    ),
                  )
                : [el('span', { class: 'empty-cell' }, '—')]),
            ),
          );
        }),
      ),
    );
  }

  function render() {
    const finished = isFinished(lots, gameState.players) || currentLotIndex(lots) === -1;
    const stats = playerStats(lots, gameState.players);
    const index = currentLotIndex(lots);
    const lot = index >= 0 ? lots[index] : null;
    const starter = getStarter();
    const maxPrice = maxLivePrice(stats);

    const stage = finished
      ? el(
          'main',
          { class: 'stage' },
          themeChip(true),
          renderMesaHead(stats),
          renderAutoCard(),
          renderMesaList(stats),
        )
      : el(
          'main',
          { class: readOnly ? 'stage stage--d' : 'stage stage--toast stage--d' },
          renderLoteHead(index),
          renderLotTicket(lot, starter, maxPrice, readOnly),
          renderTargetList(stats),
          renderHistory(finished),
        );

    screen.replaceChildren(
      backdropEl,
      topbarEl,
      stage,
      fixUi ? fixUi.layer : null,
      toastEl,
      statusMsg,
    );
  }

  // ---- Topbar + wiring ----------------------------------------------------

  const topbarEl = el(
    'header',
    { class: 'topbar' },
    el(
      'button',
      {
        class: 'btn ghost back',
        type: 'button',
        onclick: async () => {
          gone = true;
          stopPolls();
          if (isRoomMode) {
            await leaveRoom().catch(() => {});
          }
          goHome();
        },
      },
      isRoomMode ? icons.leave() : icons.arrowLeft(),
      el('span', {}, isRoomMode ? 'Salir de la sala' : 'Juegos'),
    ),
    el('span', { class: 'topbar-title' }, 'Subasta'),
    musicButton(),
  );

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (event) => {
      if (gone || event['key'] !== 'Escape' || fix.index < 0) return;
      event.preventDefault?.();
      if (fix.confirmOpen) {
        fix.confirmOpen = false;
        updateFixSheet();
      } else {
        closeFix();
      }
    });
  }

  if (!readOnly) buildFixSheet();
  render();

  (async () => {
    if (!isRoomMode) return;
    const { data: room } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', code)
      .single();
    if (!room) return;
    remote = { items: room.config?.catalog ?? [], config: room.config };
    if (room.config?.game_state) {
      applySnapshot(room.config.game_state);
    } else {
      const { data: roster } = await supabase
        .from('players')
        .select('id, name, avatar')
        .eq('room_code', code)
        .order('joined_at');
      gameState.players = (roster ?? []).map((p) => ({
        ...p,
        money: BASE_MONEY,
        items: [],
        slots: SLOTS_PER_PLAYER,
      }));
      gameState.order = [...gameState.players.map((_, i) => i)];
      gameState.starterIndex = 0;
      lots = buildLots(itemsOf());
      if (state.isHost) {
        await clearAllRegistrations();
        await saveRemote();
      }
    }
    startRealtime();
    const { data: fresh } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', code)
      .maybeSingle();
    if (fresh) {
      remote = { items: fresh.config?.catalog ?? remote?.items ?? [], config: fresh.config };
      if (fresh.config?.game_state) applySnapshot(fresh.config.game_state);
    }
    render();
    if (state.isHost) reconcileRegistrations();
  })();

  return screen;
});

/** Shared end-of-game screen: local teams summary, or the realtime room end.
 *
 * Room mode: the main button is «Volver a la sala». The HOST rewinds the room
 * back to the lobby (state 'lobby', the finished game's data gone, the players
 * and their names/avatars untouched) and everyone else's end screen follows
 * the room in on its own — realtime, with the same read-only poll the Subasta
 * screens keep under the channel. A guest that taps first is never sent home
 * and never deletes anything: it waits here until the host reopens the room.
 * «Salir de la sala» in the topbar stays the way to leave for good (leaveRoom: the host
 * deletes the room, a joiner only removes its own row). */
registerScreen('subasta-end', ({ fromRoom } = {}) => {
  const roomMode = !!(fromRoom && state.roomCode);
  const code = state.roomCode;
  const action = endAction({ roomMode, isHost: state.isHost });
  const screen = el('main', { class: 'screen subasta-end', 'data-game': 'subasta' });
  let gone = false;
  let busy = false;
  let pollTimer = null;
  let channel = null;
  let graceTimer = null;
  let waitingReveal = false;
  let teams = [];
  let scores = [];

  const stopWatch = () => {
    if (pollTimer) {
      clearPageInterval(pollTimer);
      pollTimer = null;
    }
    if (graceTimer) {
      clearPageTimeout(graceTimer);
      graceTimer = null;
    }
    const ch = channel;
    channel = null;
    if (ch && state.channel === ch) state.channel = null;
    ch?.unsubscribe();
  };

  /** Gold note under the actions (never red: no error look on a waiting
   *  screen). Mounted only when there is something to say, so the end screen
   *  keeps its tight layout until then. */
  const showNote = (icon, message) => {
    note.replaceChildren(icon, ` ${message}`);
    if (note.parent !== actions) actions.append(note);
  };

  /** Follow the room: back to the lobby, or home if it is gone. */
  const follow = (next) => {
    if (gone || next === 'stay') return;
    gone = true;
    stopWatch();
    if (next === 'lobby') {
      go('lobby');
      return;
    }
    // Room destroyed (or vanished): same message and exit as the game screens.
    document.querySelector('.gen-overlay')?.remove();
    state.notice = 'Quien creó la sala salió de la sala.';
    leaveRoom().finally(() => go('home'));
  };

  /** The AI's private notes for this room: one fetch when the screen mounts.
   *  Every way it can go wrong (an RPC not deployed yet, a room played before
   *  the scores existed, a dropped request) is an empty list, which the mesas
   *  paint as «—»: a missing note never turns into an error on screen. */
  const loadScores = async () => {
    if (!roomMode) return [];
    try {
      const { data, error } = await supabase.rpc('subasta_scores', { p_code: code });
      if (error) {
        console.error('subasta scores', error.message);
        return [];
      }
      if (Array.isArray(data)) return data;
      return data ? [data] : [];
    } catch (err) {
      console.error('subasta scores', err?.message ?? err);
      return [];
    }
  };

  /** HOST: rewind the room so the same players set up a new game in it. */
  const reopenRoom = async () => {
    if (busy || gone) return;
    busy = true;
    button.disabled = true;
    try {
      // Merge into the row's freshest config, never into the lobby-time
      // snapshot in memory: a stale base would wipe what others wrote.
      const { data: room, error: readErr } = await supabase
        .from('rooms')
        .select('config')
        .eq('id', code)
        .maybeSingle();
      if (readErr) throw readErr;
      if (!room) throw new Error('La sala ya no existe');
      const { error: updateErr } = await supabase
        .from('rooms')
        .update({ state: 'lobby', config: resetRoomConfig(room.config) })
        .eq('id', code);
      if (updateErr) throw updateErr;
      follow('lobby');
    } catch (err) {
      console.error('subasta end reopen', err?.message ?? err);
      showNote(icons.alert('ic-inline'), 'No se pudo volver a la sala. Intenta de nuevo.');
      button.disabled = false;
    } finally {
      busy = false;
    }
  };

  const button = el(
    'button',
    { class: 'btn primary', onclick: () => {
      if (action === 'home') {
        goHome();
        return;
      }
      if (action === 'reopen-lobby') {
        reopenRoom();
        return;
      }
      // Guest: show the waiting state and keep following the room.
      showNote(icons.timer('ic-inline'), 'Esperando a que el anfitrión regrese a la sala…');
      button.remove();
    } },
    action === 'home' ? 'Volver al inicio' : 'Volver a la sala',
  );

  const note = el('p', { class: 'status-line', role: 'status' });
  // The way out lives in the screen's own dock and appears with the tables at
  // reveal time: «Volver a la sala» (or «Volver al inicio») plus the discreet
  // «Salir de la sala» in the topbar.
  const actions = el('div', { class: 'end-actions' }, button);
  const topbarEl = roomMode
    ? topbar(() => {
        gone = true;
        stopWatch();
        document.querySelector('.gen-overlay')?.remove();
        leaveRoom().finally(() => go('home'));
      }, 'Salir de la sala')
    : null;

  const renderReveal = (revealAt) => {
    if (gone) return;
    const reveal = loteriaCards(teams, scores, {
      revealAt: revealAt ?? undefined,
      reducedMotion: prefersReducedMotion(),
      schedule: pageTimeout,
      cancel: clearPageTimeout,
      actions,
    });
    screen.replaceChildren(...(topbarEl ? [topbarEl] : []), reveal);
  };

  const applyRevealAt = (value) => {
    if (!waitingReveal || !validRevealAt(value)) return;
    waitingReveal = false;
    if (graceTimer) {
      clearPageTimeout(graceTimer);
      graceTimer = null;
    }
    renderReveal(value);
  };

  (async () => {
    let roomState = null;
    let rawRevealAt = null;
    if (roomMode) {
      const { data: room } = await supabase
        .from('rooms')
        .select('config, state')
        .eq('id', code)
        .single();
      roomState = room?.state ?? null;
      rawRevealAt = room?.config?.reveal_at ?? null;
      const snap = room?.config?.game_state;
      if (snap?.players) {
        teams = snap.players.map((p) => ({
          id: p.id,
          name: p.name ?? p.id,
          avatar: p.avatar ?? null,
          money: p.money ?? 0,
          items: p.items ?? [],
        }));
      }
    }
    if (gone) return;
    // The private scores, once: they are what this screen is about.
    scores = await loadScores();
    if (gone) return;
    if (!roomMode) {
      renderReveal(new Date(Date.now() + REVEAL_COUNTDOWN_MS).toISOString());
      return;
    }
    if (validRevealAt(rawRevealAt)) {
      renderReveal(rawRevealAt);
    } else if (prefersReducedMotion()) {
      renderReveal(undefined);
    } else {
      // A missing or invalid timestamp gets a short grace for the host's
      // write/realtime update, then shows the tables instead of blocking.
      waitingReveal = true;
      renderReveal(new Date(Date.now() + REVEAL_GRACE_MS).toISOString());
      graceTimer = pageTimeout(() => {
        graceTimer = null;
        waitingReveal = false;
      }, REVEAL_GRACE_MS);
    }

    // The host got here first: follow the room right away.
    follow(endRoute({ state: roomState }));
    if (gone) return;

    try {
      channel = freshChannel(`subasta-end:${code}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
          (payload) => {
            follow(endRoute({ deleted: isRoomDeleted(payload), state: payload?.new?.state }));
            if (!gone) applyRevealAt(payload?.new?.config?.reveal_at);
          },
        )
        .subscribe();
      state.channel = channel;
    } catch (err) {
      // A websocket that cannot even be created must not take the screen down:
      // the poll below keeps following the room.
      console.error('subasta end realtime subscribe:', err?.message ?? err);
    }
    if (state.isHost) {
      startRoomHeartbeat(code);
    } else {
      startHostWatch(code, () => {
        if (gone) return;
        gone = true;
        stopWatch();
        state.notice = 'Quien creó la sala salió de la sala.';
        document.querySelector('.gen-overlay')?.remove();
        leaveRoom().finally(() => go('home'));
      });
    }
    // Poll net under the realtime channel: a frozen websocket (backgrounded
    // phone) must not leave the players stuck on the end screen.
    pollTimer = pageInterval(async () => {
      if (gone) {
        stopWatch();
        return;
      }
      const { data: row } = await supabase
        .from('rooms')
        .select('state, config')
        .eq('id', code)
        .maybeSingle();
      follow(endRoute({ deleted: !row, state: row?.state }));
      if (!gone) applyRevealAt(row?.config?.reveal_at);
    }, 6000);
  })();

  return screen;
});

export {};

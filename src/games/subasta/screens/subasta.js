import { registerScreen, go, el, topbar, musicButton } from '../../../shared/ui.js';
import { icons } from '../../../shared/icons.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { state, leaveRoom, isRoomDeleted, startRoomHeartbeat, startHostWatch } from '../../../shared/state.js';
import { avatarBadge } from '../../../shared/avatars.js';
import { showRegisterSheet } from '../components/register-sheet.js';
import { loteriaCards } from '../components/loteria-cards.js';
import * as uiModule from '../../../shared/ui.js';
import { pageInterval, clearPageInterval } from '../../../shared/lifecycle.js';

/** Leave the game through ClientRouter (falls back to a hard exit in tests). */
function goHome() {
  if (typeof uiModule.navigateTo === 'function') return uiModule.navigateTo('/');
  window.location.href = '/';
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
  for (const key of ['game_state', 'catalog', 'auction_items', 'auction_theme']) delete next[key];
  next.game = 'subasta';
  return next;
}

/**
 * Subasta game screen.
 * Two modes:
 * - Demo: players + items arrive via params, all state is local.
 * - Room: state lives in rooms.config.game_state and syncs over Realtime.
 *   The HOST is the only arbiter and writer: it collects every player's
 *   registration row and, when they all agree, applies the result, saves the
 *   shared snapshot and clears the rows. Joiners advance ONLY from the
 *   snapshot (realtime or their poll) — they never resolve, write or delete.
 */
registerScreen('subasta-game', ({ roomCode, players, items, onRegister }) => {
  const isRoomMode = !players && !items && state.roomCode;
  const code = roomCode ?? state.roomCode ?? 'DEMO';

  // Remote shared state (room mode). Local fallback in demo mode.
  let remote = null;
  let gone = false;
  // Last rooms row seen on the realtime channel (heartbeat-blink guard).
  let prevRow = null;

  // Poll nets under the realtime channel (a dead or stale channel must never
  // freeze the game): the host re-runs the arbiter every 4 s, a joiner
  // re-reads the room every 6 s. Stopped on every exit path, lobby-style.
  let pollTimer = null;
  const stopPolls = () => {
    if (pollTimer) {
      clearPageInterval(pollTimer);
      pollTimer = null;
    }
  };
  // Last snapshot applied (JSON): the joiner poll only repaints when the
  // shared game_state actually changed.
  let lastSnapJson = null;
  // Last registration rows painted in the live panel: keeps the host's 4 s
  // poll from re-rendering an unchanged panel (blink churn).
  let lastPanelKey = null;

  // Game state
  let currentItemIndex = 0;
  // Idempotency guard: a resolved item index is applied once per client, so
  // concurrent resolvers (the direct call plus a late realtime event) cannot
  // double-apply and skip an item.
  let lastAppliedIndex = -1;
  let gameState = {
    players: (players ?? []).map((p) => ({
      ...p,
      money: 20,
      items: [],
      slots: 4,
    })),
    order: [...(players ?? []).map((_, i) => i)],
    starterIndex: 0,
  };

  const screen = el('div', { class: 'screen subasta-screen' });

  const itemsOf = () => (isRoomMode ? remote?.items ?? [] : items);
  const getCurrentItem = () => itemsOf()[currentItemIndex];
  const getStarter = () => gameState.players[gameState.order[gameState.starterIndex]];
  const isFull = (p) => p.items.length >= p.slots;

  // Tier is kept in the data (generation + ordering) but never shown on the
  // card: nobody should know an item is a sabotage until it is too late.

  const renderItemCard = () => {
    const item = getCurrentItem();
    if (!item) return el('div', { class: 'item-card' }, 'No hay más ítems');

    const starter = getStarter();
    return el(
      'div',
      { class: 'item-card' },
      el('h1', { class: 'item-name' }, item.name),
      el('p', { class: 'item-note' }, item.note),
      el(
        'p',
        { class: 'item-hint' },
        'Empieza la oferta: ',
        el('strong', {}, starter.name),
      ),
    );
  };
  const renderOrderBar = () => {
    const starter = getStarter();
    return el(
      'div',
      { class: 'order-bar' },
      ...gameState.order.map((idx) => {
        const p = gameState.players[idx];
        const isStarter = p.id === starter.id;
        return el(
          'span',
          { class: `order-chip${isStarter ? ' starter' : ''}` },
          isStarter ? '▶ ' : '',
          avatarBadge(p, { el, icons }),
          p.name,
        );
      }),
    );
  };

  const renderTable = () => {
    return el(
      'div',
      { class: 'table-card' },
      el(
        'table',
        { class: 'table subasta-table' },
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            el('th', {}, 'Jugador'),
            el('th', {}, 'Espacios'),
            el('th', {}, 'Ítems'),
            el('th', {}, 'Gastado'),
            el('th', {}, 'Sobra'),
          ),
        ),
        el(
          'tbody',
          {},
          ...gameState.players.map((p) => {
            const spent = 20 - p.money;
            return el(
              'tr',
              {},
              el('td', {}, avatarBadge(p, { el, icons }), p.name),
              el(
                'td',
                {},
                el(
                  'div',
                  { class: 'slots' },
                  ...Array.from({ length: p.slots }, (_, i) =>
                    el('span', { class: `slot${i < p.items.length ? ' full' : ''}` })
                  ),
                ),
              ),
              el(
                'td',
                {},
                p.items.length > 0
                  ? el(
                      'div',
                      { class: 'items-list' },
                      ...p.items.map((it) => el('span', { class: 'mini' }, it.name)),
                    )
                  : el('span', { class: 'empty-cell' }, '—'),
              ),
              el('td', { class: 'money-out' }, `$${spent}`),
              el('td', { class: 'money-left' }, `$${p.money}`),
            );
          }),
        ),
      ),
    );
  };

  /**
   * When exactly one player still has open slots, every remaining item goes
   * to them automatically (no auction possible, no cost) and the game ends.
   * @returns {boolean} true if the game auto-finished
   */
  const autoAssignRemaining = () => {
    const open = gameState.players.filter((p) => !isFull(p));
    if (open.length !== 1) return false;
    const last = open[0];
    while (currentItemIndex < itemsOf().length && !isFull(last)) {
      const item = itemsOf()[currentItemIndex++];
      last.items.push({ name: item.name, cost: 0 });
    }
    return true;
  };

  const finishIfNeeded = () => {
    if (currentItemIndex >= itemsOf().length || gameState.players.every(isFull)) {
      renderGameOver();
      return true;
    }
    return false;
  };

  let sheetBusy = false;

  const handleRegister = async () => {
    // One sheet at a time: a second tap while one is open must not stack
    // another overlay on top (the stuck-empty-sheet bug).
    if (sheetBusy) return;
    sheetBusy = true;
    try {
      const eligiblePlayers = gameState.players
        .filter((p) => !isFull(p))
        .map((p) => ({
          id: p.id,
          name: p.name,
          money: p.money,
          full: isFull(p),
        }));

      if (eligiblePlayers.length === 0) {
        // Nobody can bid: finish the game with what there is. Only the host
        // may write the finishing state (rooms UPDATE is host-only); a joiner
        // just waits for the host's result instead of a doomed update.
        if (isRoomMode && !state.isHost) return;
        currentItemIndex = itemsOf().length;
        renderGameOver();
        return;
      }

      const result = await showRegisterSheet(eligiblePlayers);

      if (!result) return; // sheet closed without submitting

      const { playerId, price } = result;

      if (isRoomMode) {
        // Registration protocol: my row = MY version of what happened. The
        // live table (realtime) compares everyone's rows; the item only
        // resolves when all rows say the same winner+price — and only the
        // HOST resolves it (joiners never apply, write or delete).
        // Guard the seeding race: the button renders before the async roster
        // seed lands; registering with zero players would end the game.
        if (gameState.players.length === 0) return;
        const { error: regErr } = await supabase
          .from('subasta_registrations')
          .upsert({
            room_code: code,
            item_index: currentItemIndex,
            player_id: state.playerId,
            winner_id: playerId,
            price,
            confirmed: true,
          });
        if (regErr) {
          console.error('subasta register', regErr.message);
          return;
        }
        await afterMyRegistration();
        return;
      }

      // Demo mode: single player, straight to the outcome.
      applyResult(playerId, price);

    } finally {
      sheetBusy = false;
    }
  };

  // ---- Room mode: shared state in rooms.config.game_state + Realtime ----

  /** Serialize the local game state for the room row (names included: the
   *  realtime repaint uses this snapshot verbatim). */
  const snapshot = () => ({
    item_index: currentItemIndex,
    players: gameState.players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar ?? null,
      money: p.money,
      items: p.items,
      slots: p.slots,
    })),
    order: gameState.order,
    starter_index: gameState.starterIndex,
  });

  /** Apply a remote snapshot to the local game state. */
  const applySnapshot = (snap) => {
    if (!snap || typeof snap !== 'object') return;
    lastSnapJson = JSON.stringify(snap);
    lastPanelKey = null;
    currentItemIndex = Number(snap.item_index) || 0;
    gameState.players = (snap.players ?? []).map((p) => ({
      ...p,
      items: Array.isArray(p.items) ? p.items : [],
    }));
    gameState.order = Array.isArray(snap.order) ? snap.order : gameState.order;
    gameState.starterIndex = Number(snap.starter_index) || 0;
  };

  /** Push the local state; the realtime update repaints everyone (incl. us).
   *
   *  The merge base must be the FRESHEST known config: `remote.config` (kept
   *  current by the initial fetch, realtime and the poll from the rooms row)
   *  wins over `state.room.config`, which is the lobby-time snapshot and can
   *  predate the edge function's catalog write — basing the merge on it wiped
   *  catalog/auction_theme/recent_catalog for every joiner (the host kept
   *  playing from memory and only a page refresh recovered the items). The
   *  stale lobby keys only fill gaps the fresh row lacks. The catalog gets an
   *  extra guarantee: when even the freshest config arrived without one (a
   *  catalog-less realtime update), the last known `remote.items` are
   *  re-attached so the write can never publish a catalog-less room. */
  const saveRemote = async (finished = false) => {
    const base = { ...(state.room?.config ?? {}), ...(remote?.config ?? {}) };
    if (!base.catalog?.length && remote?.items?.length) base.catalog = remote.items;
    const config = { ...base, game_state: snapshot() };
    const patch = { config };
    if (finished) patch.state = 'result';
    const { error } = await supabase.from('rooms').update(patch).eq('id', code);
    if (error) console.error('subasta save', error.message);
  };

  /** Host poll: re-run the arbiter — the net under a dead/stale channel. */
  const pollRegistrations = async () => {
    if (gone) {
      stopPolls();
      return;
    }
    await arbitrate();
  };

  /** Joiner poll: re-read the room — the net under a dead/stale channel. */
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
      // Room gone (host left): home with a notice, like the realtime DELETE.
      gone = true;
      stopPolls();
      state.channel?.unsubscribe();
      state.channel = null;
      document.querySelector('.gen-overlay')?.remove();
      state.notice = 'El host salió de la sala.';
      go('home');
      return;
    }
    if (row.state === 'result') {
      gone = true;
      stopPolls();
      state.channel?.unsubscribe();
      state.channel = null;
      go('subasta-end', { fromRoom: true });
      return;
    }
    if (row.state === 'lobby') {
      // The host brought the room back to the lobby from the end screen: a
      // player still parked on the game screen follows it inside.
      gone = true;
      stopPolls();
      state.channel?.unsubscribe();
      state.channel = null;
      go('lobby');
      return;
    }
    const snap = row.config?.game_state;
    if (!snap || row.state !== 'playing') return;
    if (JSON.stringify(snap) === lastSnapJson) return;
    remote = { items: row.config?.catalog ?? remote?.items ?? [], config: row.config };
    applySnapshot(snap);
    // Repaint from the fresh snapshot; if a registration round is already
    // underway for the new item, the live panel comes back too.
    await refreshRegistrationPanel();
  };

  const startRealtime = () => {
    let channel = null;
    try {
      channel = freshChannel(`subasta:${code}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
          (payload) => {
            if (gone) return;
            // Host destroyed the room (or it vanished): everyone goes home.
            if (isRoomDeleted(payload)) {
              gone = true;
              stopPolls();
              channel.unsubscribe();
              state.channel = null;
              document.querySelector('.gen-overlay')?.remove();
              state.notice = 'El host salió de la sala.';
              go('home');
              return;
            }
            const row = payload.new;
            if (!row) return;
            // Mirror the joiner poll: an update whose config lost the catalog
            // must never blank the items we already know — joiners would see
            // "no more items" until a page refresh.
            remote = { items: row.config?.catalog ?? remote?.items ?? [], config: row.config };
            if (row.config?.game_state) applySnapshot(row.config.game_state);
            // Someone finished the game: everyone routes to the shared end screen.
            if (row.state === 'result') {
              gone = true;
              stopPolls();
              channel.unsubscribe();
              state.channel = null;
              go('subasta-end', { fromRoom: true });
              return;
            }
            if (row.state === 'lobby') {
              // Back to the room after the end screen (see the joiner poll).
              gone = true;
              stopPolls();
              channel.unsubscribe();
              state.channel = null;
              go('lobby');
              return;
            }
            if (row.state === 'playing') {
              // The host heartbeat only touches last_seen every 30 s; repainting
              // the whole screen for it blinks. Skip when nothing else changed.
              const prev = prevRow;
              prevRow = row;
              const { last_seen: _a, ...before } = prev ?? {};
              const { last_seen: _b, ...after } = row ?? {};
              if (prev && JSON.stringify(before) === JSON.stringify(after)) return;
              render();
            }
          },
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'subasta_registrations', filter: `room_code=eq.${code}` },
          () => {
            if (gone) return;
            // Live panel for everyone; the resolution itself is host-only.
            if (state.isHost) arbitrate();
            else refreshRegistrationPanel();
          },
        )
        .subscribe();
      state.channel = channel;
    } catch (err) {
      // A websocket that cannot even be created (blocked, unsupported) must
      // not take the screen down: the polls below keep the game alive.
      console.error('subasta realtime subscribe:', err?.message ?? err);
    }
    // Keep the room alive (host) or detect a vanished host (joiner), exactly
    // like the lobby: without this, a long game gets deleted by the 1 h
    // cleanup cron and joiners sit forever after the host tab closes.
    if (state.isHost) {
      startRoomHeartbeat(code);
    } else {
      startHostWatch(code, () => {
        if (gone) return;
        gone = true;
        stopPolls();
        channel?.unsubscribe();
        if (state.channel) state.channel = null;
        state.notice = 'El host salió de la sala.';
        document.querySelector('.gen-overlay')?.remove();
        leaveRoom().finally(() => go('home'));
      });
    }
    // Poll nets under the realtime channel: channels created before the
    // publication fix stay dead, and backgrounded mobile browsers freeze
    // websockets anyway. The host re-runs the arbiter every 4 s; a joiner
    // re-reads the room every 6 s. Stopped on every exit path (lobby style).
    stopPolls();
    pollTimer = pageInterval(state.isHost ? pollRegistrations : pollRoom, state.isHost ? 4000 : 6000);
  };

  (async () => {
    if (!isRoomMode) return;
    const { data: room } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', code)
      .single();
    if (!room) return;
    prevRow = room;
    remote = { items: room.config?.catalog ?? [], config: room.config };
    if (room.config?.game_state) {
      applySnapshot(room.config.game_state);
    } else {
      // First entry into the game: seed players from the real room roster.
      const { data: roster } = await supabase
        .from('players')
        .select('id, name, avatar')
        .eq('room_code', code)
        .order('joined_at');
      gameState.players = (roster ?? []).map((p) => ({ ...p, money: 20, items: [], slots: 4 }));
      gameState.order = [...gameState.players.map((_, i) => i)];
      // Only the host seeds the shared snapshot (rooms UPDATE is host-only);
      // a joiner keeps the local seed until the host's snapshot arrives.
      if (state.isHost) await saveRemote();
    }
    startRealtime();
    // Close the subscribe race: a redundant route (e.g. the lobby's 8 s poll
    // fallback) can fetch a stale snapshot before the channel subscribes and
    // then miss the update broadcast in between. Re-read now that we are live.
    const { data: fresh } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', code)
      .maybeSingle();
    if (fresh) {
      prevRow = fresh;
      remote = { items: fresh.config?.catalog ?? [], config: fresh.config };
      if (fresh.config?.game_state) applySnapshot(fresh.config.game_state);
    }
    render();
  })();

  const renderGameOver = () => {
    const finish = async () => {
      if (isRoomMode) {
        await saveRemote(true);
        gone = true;
        stopPolls();
        go('subasta-end', { fromRoom: true });
      } else {
        showLocalGameOver();
      }
    };
    finish();
  };

  const showLocalGameOver = () => {
    screen.replaceChildren(
      topbar(() => { goHome(); }, 'Salir'),
      // No room means no private scores: every note is a «—» until the debate.
      loteriaCards(gameState.players),
      el(
        'div',
        { class: 'end-actions' },
        el(
          'button',
          { class: 'btn primary', onclick: async () => {
            if (isRoomMode) {
              await saveRemote(true);
              go('subasta-end', { fromRoom: true });
            } else {
              goHome();
            }
          } },
          'Volver al inicio',
        ),
      ),
    );
  };

  /** Apply a consensual result to the local state and advance. */
  const applyResult = async (playerId, price, itemIndex = currentItemIndex) => {
    // Idempotent per item index: concurrent resolvers (the direct call plus a
    // late realtime event) must not apply the same result twice and skip an
    // item. Each index advances the game exactly once.
    if (lastAppliedIndex === itemIndex) return;
    const player = gameState.players.find((p) => p.id === playerId);
    const item = itemsOf()[itemIndex];
    if (!player || !item) return;
    lastAppliedIndex = itemIndex;

    player.items.push({ name: item.name, cost: price });
    player.money -= price;

    // Move to next starter (player after winner)
    const winnerOrderIdx = gameState.order.indexOf(
      gameState.players.indexOf(player)
    );
    gameState.starterIndex = (winnerOrderIdx + 1) % gameState.order.length;

    if (onRegister) onRegister({ playerId, itemName: item.name, price });

    currentItemIndex = itemIndex + 1;

    // Only one player left with slots: no auction is possible, so the
    // remaining items are auto-assigned to them and the game ends.
    const autoDone = autoAssignRemaining();

    if (isRoomMode) {
      // Persist the snapshot BEFORE the arbiter clears the registration rows:
      // a crash in between always leaves a recoverable state (rows of an
      // already-applied item are ignored once item_index moved past them).
      await saveRemote(autoDone);
      if (autoDone) {
        gone = true;
        stopPolls();
        go('subasta-end', { fromRoom: true });
        return;
      }
    }
    if (!finishIfNeeded()) render();
  };

  /** Live registration panel: every player registers their own version
   *  (who got it and for how much); the table fills in real time and the
   *  item only resolves when every row says the SAME thing. Nobody
   *  confirms anybody else's word — you can't vouch for a liar. */
  let registering = false;

  const openMyRegistration = async () => {
    if (registering) return;
    registering = true;
    try {
      const candidates = gameState.players.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar ?? null,
        money: p.money,
        full: isFull(p),
      }));
      const result = await showRegisterSheet(candidates);
      if (!result) return; // closed without submitting

      const { error } = await supabase
        .from('subasta_registrations')
        .upsert({
          room_code: code,
          item_index: currentItemIndex,
          player_id: state.playerId,
          winner_id: result.playerId,
          price: result.price,
          confirmed: true,
        });
      if (error) return console.error('subasta register', error.message);
      // Realtime may lag or swallow own-row events: evaluate directly too.
      await afterMyRegistration();
    } finally {
      registering = false;
    }
  };

  /** Read the confirmed registration rows for one item index. */
  const readRegistrations = async (itemIndex) => {
    const { data: rows, error } = await supabase
      .from('subasta_registrations')
      .select('player_id, winner_id, price, confirmed')
      .eq('room_code', code)
      .eq('item_index', itemIndex);
    if (error || !rows) return null;
    return rows.filter((r) => r.confirmed);
  };

  /** After my row lands: the host arbitrates immediately, a joiner just
   *  refreshes the live panel (realtime may lag or swallow own-row events). */
  const afterMyRegistration = async () => {
    if (state.isHost) await arbitrate();
    else await refreshRegistrationPanel();
  };

  /**
   * HOST-ONLY arbiter: read the registration rows for the current item and
   * resolve only when EVERY player submitted the same winner+price. The host
   * applies the result locally, persists the snapshot (only the host can
   * update rooms) and only THEN clears the rows, so a crash between the two
   * always leaves a recoverable state. Joiners never run this: they advance
   * from the shared snapshot instead, which kills the resolve/delete race
   * where the loser read zero rows, rendered without applying, and a joiner
   * "resolved" an item its RLS-blocked saveRemote could never publish.
   */
  const arbitrate = async () => {
    if (gone || !isRoomMode || !state.isHost) return;
    const itemIndex = currentItemIndex;
    const submitted = await readRegistrations(itemIndex);
    if (!submitted || submitted.length === 0) return;

    const pairs = new Set(submitted.map((r) => `${r.winner_id}:${r.price}`));
    const allIn = submitted.length >= gameState.players.length;

    // Full agreement: apply once (idempotent per index), then clear the rows.
    if (allIn && pairs.size === 1) {
      const { winner_id: winnerId, price } = submitted[0];
      await applyResult(winnerId, price, itemIndex);
      await supabase
        .from('subasta_registrations')
        .delete()
        .eq('room_code', code)
        .eq('item_index', itemIndex);
      return;
    }

    renderRegistrationPanel(submitted, allIn && pairs.size > 1);
  };

  /**
   * JOINER panel refresh (display-only): repaint the live table from the
   * rows everyone can read. A joiner NEVER applies a result from the rows —
   * only the shared snapshot (realtime or the poll) advances its game. Zero
   * rows for the current index is the normal empty state after the host
   * cleared them: back to the normal view, never an empty panel.
   */
  const refreshRegistrationPanel = async () => {
    if (gone || !isRoomMode || state.isHost) return;
    const submitted = await readRegistrations(currentItemIndex);
    if (!submitted) return;
    if (submitted.length === 0) {
      render();
      return;
    }
    const pairs = new Set(submitted.map((r) => `${r.winner_id}:${r.price}`));
    const allIn = submitted.length >= gameState.players.length;
    renderRegistrationPanel(submitted, allIn && pairs.size > 1);
  };

  /** The live table; disputed marks rows that don't match the majority. */
  const renderRegistrationPanel = (submitted, disputed) => {
    // Poll churn guard: the host's 4 s poll re-renders this panel on every
    // tick; skip when the rows (and thus the whole panel) are unchanged.
    const key = JSON.stringify(submitted);
    if (key === lastPanelKey) return;
    lastPanelKey = key;
    const item = getCurrentItem();
    const partner = (id) => gameState.players.find((p) => p.id === id);
    const nameOf = (id) => partner(id)?.name ?? '¿?';
    const byId = (id) => avatarBadge(partner(id) ?? { id }, { el, icons });

    // Mark the minority rows when the records disagree.
    const counts = new Map();
    for (const r of submitted) {
      const k = `${r.winner_id}:${r.price}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const best = Math.max(0, ...counts.values());
    const offRow = (r) => disputed && counts.get(`${r.winner_id}:${r.price}`) < best;

    const pending = gameState.players.filter(
      (p) => !submitted.some((r) => r.player_id === p.id),
    );

    const body =
      submitted.length === 0
        ? el('p', { class: 'hint' }, 'Nadie ha registrado todavía.')
        : el(
            'table',
            { class: 'reg-table' },
            el(
              'thead',
              {},
              el(
                'tr',
                {},
                el('th', {}, 'Jugador'),
                el('th', {}, 'Adquirió'),
                el('th', {}, 'Cantidad'),
              ),
            ),
            el(
              'tbody',
              {},
              ...submitted.map((r) =>
                el(
                  'tr',
                  { class: offRow(r) ? 'reg-off' : '' },
                  el('td', {}, byId(r.player_id), nameOf(r.player_id)),
                  el('td', {}, nameOf(r.winner_id)),
                  el('td', { class: 'reg-price' }, `$${r.price}`),
                ),
              ),
              ...pending.map((p) =>
                el(
                  'tr',
                  { class: 'reg-pending' },
                  el('td', {}, avatarBadge(p, { el, icons }), p.name),
                  el('td', {}, 'registrando…'),
                  el('td', {}, '—'),
                ),
              ),
            ),
          );

    screen.replaceChildren(
      renderTopbar(),
      el(
        'main',
        { class: 'subasta-main' },
        el(
          'div',
          { class: 'item-card consensus-card' },
          el('p', { class: 'consensus-proposal' },
            '¿Quién se quedó con ',
            el('strong', {}, item?.name ?? 'este ítem'),
            ' y por cuánto?',
          ),
          disputed
            ? el('p', { class: 'reg-alert' },
                'Ni se pusieron de acuerdo...')
            : el('p', { class: 'hint' }, 'Cada quien registra lo que escuchó; la tabla se arma en vivo.'),
          body,
        ),
        el(
          'button',
          { class: 'btn primary register-btn', onclick: openMyRegistration },
          icons.edit(),
          'Registrar mi versión',
        ),
        renderTable(),
      ),
    );
  };


  /** Shared topbar (consensus/waiting/disagreement panels reuse it). */
  const renderTopbar = () =>
    el(
      'header',
      { class: 'topbar' },
      el(
        'button',
        { class: 'btn ghost back', onclick: async () => {
          gone = true;
          stopPolls();
          if (isRoomMode) {
            await leaveRoom().catch(() => {});
          }
          goHome();
        } },
        icons.leave(),
        'Salir',
      ),
      el('span', { class: 'topbar-title' }, 'Subasta'),
      el('span', { class: 'topbar-code' }, code),
      musicButton(),
    );

  const render = () => {
    lastPanelKey = null;
    screen.replaceChildren(
      renderTopbar(),
      el(
        'main',
        { class: 'subasta-main' },
        renderOrderBar(),
        renderItemCard(),
        el(
          'button',
          { class: 'btn primary register-btn', onclick: handleRegister },
          icons.edit(),
          'Registrar quién se lo quedó',
        ),
        renderTable(),
      ),
    );
  };

  render();
  return screen;
});

/** Config placeholder (T3): theme input + AI catalog generation. */
registerScreen('subasta-config', () => {
  return el(
    'main',
    { class: 'screen subasta-config' },
    topbar(() => go('lobby'), 'Volver'),
    el('h2', {}, 'Configurar subasta'),
    el('p', { class: 'hint' }, 'Aquí irá el tema para la IA y la generación del catálogo.'),
  );
});

/** Shared end-of-game screen: local teams summary, or the realtime room end.
 *
 * Room mode: the main button is «Volver a la sala». The HOST rewinds the room
 * back to the lobby (state 'lobby', the finished game's data gone, the players
 * and their names/avatars untouched) and everyone else's end screen follows
 * the room in on its own — realtime, with the same read-only poll the Subasta
 * screens keep under the channel. A guest that taps first is never sent home
 * and never deletes anything: it waits here until the host reopens the room.
 * «Salir» in the topbar stays the way to leave for good (leaveRoom: the host
 * deletes the room, a joiner only removes its own row). */
registerScreen('subasta-end', ({ fromRoom } = {}) => {
  const roomMode = !!(fromRoom && state.roomCode);
  const code = state.roomCode;
  const action = endAction({ roomMode, isHost: state.isHost });
  const screen = el('main', { class: 'screen subasta-end' });
  let gone = false;
  let busy = false;
  let pollTimer = null;
  let channel = null;

  const stopWatch = () => {
    if (pollTimer) {
      clearPageInterval(pollTimer);
      pollTimer = null;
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
    state.notice = 'El host salió de la sala.';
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
  // The evidence opens the debate; the way out lives in the screen's own dock:
  // «Volver a la sala» (primary) and, in the topbar, the discreet «Salir».
  const actions = el('div', { class: 'end-actions' }, button);

  (async () => {
    let teams = [];
    let roomState = null;
    if (roomMode) {
      const { data: room } = await supabase
        .from('rooms')
        .select('config, state')
        .eq('id', code)
        .single();
      roomState = room?.state ?? null;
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
    const scores = await loadScores();
    if (gone) return;
    screen.replaceChildren(
      ...(roomMode ? [topbar(() => {
        gone = true;
        stopWatch();
        document.querySelector('.gen-overlay')?.remove();
        leaveRoom().finally(() => go('home'));
      }, 'Salir')] : []),
      loteriaCards(teams, scores),
      actions,
    );
    if (!roomMode) return;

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
        state.notice = 'El host salió de la sala.';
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
        .select('state')
        .eq('id', code)
        .maybeSingle();
      follow(endRoute({ deleted: !row, state: row?.state }));
    }, 6000);
  })();

  return screen;
});

export {};

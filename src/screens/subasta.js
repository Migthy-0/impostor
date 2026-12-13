import { registerScreen, go, el, topbar, musicButton } from '../ui.js';
import { icons } from '../icons.js';
import { supabase, freshChannel } from '../supabase.js';
import { state, leaveRoom, isRoomDeleted, startRoomHeartbeat, startHostWatch } from '../state.js';
import { avatarBadge } from '../avatars.js';
import { showRegisterSheet } from '../components/register-sheet.js';
import { loteriaCards } from '../components/loteria-cards.js';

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
      clearInterval(pollTimer);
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
    pollTimer = setInterval(state.isHost ? pollRegistrations : pollRoom, state.isHost ? 4000 : 6000);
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
      topbar(() => { window.location.href = '/'; }, 'Salir'),
      el(
        'main',
        { class: 'subasta-main' },
        loteriaCards(gameState.players),
        el(
          'button',
          { class: 'btn primary', onclick: async () => {
            if (isRoomMode) {
              await saveRemote(true);
              go('subasta-end', { fromRoom: true });
            } else {
              window.location.href = '/';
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
          window.location.href = '/';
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

/** Shared end-of-game screen: local teams summary, or realtime room result. */
registerScreen('subasta-end', ({ fromRoom }) => {
  const screen = el('main', { class: 'screen subasta-end' });

  (async () => {
    let teams = [];
    if (fromRoom && state.roomCode) {
      const { data: room } = await supabase
        .from('rooms')
        .select('config')
        .eq('id', state.roomCode)
        .single();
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

    screen.replaceChildren(
      loteriaCards(teams),
      el(
        'button',
        { class: 'btn primary', onclick: async () => {
          // End of game: leaving clears the session AND, as host, deletes the
          // room — no more ghost rooms surviving their own end screen.
          await leaveRoom().catch(() => {});
          window.location.href = '/';
        } },
        'Volver al inicio',
      ),
    );
  })();

  return screen;
});

export {};

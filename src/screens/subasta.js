import { registerScreen, go, el, topbar } from '../ui.js';
import { icons } from '../icons.js';
import { supabase, freshChannel } from '../supabase.js';
import { state, leaveRoom } from '../state.js';
import { colorFor } from '../avatar.js';
import { showRegisterSheet } from '../components/register-sheet.js';
import { loteriaCards } from '../components/loteria-cards.js';

/**
 * Subasta game screen.
 * Two modes:
 * - Demo: players + items arrive via params, all state is local.
 * - Room: state lives in rooms.config.game_state and syncs over Realtime;
 *   any player registers a result, everyone sees the same table.
 */
registerScreen('subasta-game', ({ roomCode, players, items, onRegister }) => {
  const isRoomMode = !players && !items && state.roomCode;
  const code = roomCode ?? state.roomCode ?? 'DEMO';

  // Remote shared state (room mode). Local fallback in demo mode.
  let remote = null;
  let gone = false;

  // Game state
  let currentItemIndex = 0;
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
        'Empieza la puja: ',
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
              el('td', {}, p.name),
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
        // Nobody can bid: finish the game with what there is.
        currentItemIndex = itemsOf().length;
        renderGameOver();
        return;
      }

      const result = await showRegisterSheet(eligiblePlayers);

      if (!result) return; // sheet closed without a proposal

      const { playerId, price } = result;

      // Consensus protocol: the proposer writes their proposal row; every
      // player then confirms the SAME winner+price. Only full agreement
      // resolves the item (main says 5 and Cel says 3 = no advance).
      if (isRoomMode) {
        const { error: propErr } = await supabase
          .from('subasta_registrations')
          .upsert({
            room_code: code,
            item_index: currentItemIndex,
            player_id: state.playerId,
            winner_id: playerId,
            price,
            confirmed: true,
          });
        if (propErr) {
          console.error('subasta proposal', propErr.message);
          return;
        }
        // The Realtime handler collects confirms; the resolver below fires
        // on every update. Local echo renders the waiting state now.
        renderWaitingConsensus({ winnerId: playerId, price });
        return;
      }

      // Demo mode: single proposer, straight to the outcome.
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
    currentItemIndex = Number(snap.item_index) || 0;
    gameState.players = (snap.players ?? []).map((p) => ({
      ...p,
      items: Array.isArray(p.items) ? p.items : [],
    }));
    gameState.order = Array.isArray(snap.order) ? snap.order : gameState.order;
    gameState.starterIndex = Number(snap.starter_index) || 0;
  };

  /** Push the local state; the realtime update repaints everyone (incl. us). */
  const saveRemote = async (finished = false) => {
    const config = {
      ...(state.room?.config ?? remote?.config ?? {}),
      game_state: snapshot(),
    };
    const patch = { config };
    if (finished) patch.state = 'result';
    const { error } = await supabase.from('rooms').update(patch).eq('id', code);
    if (error) console.error('subasta save', error.message);
  };

  const startRealtime = () => {
    const channel = freshChannel(`subasta:${code}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
        (payload) => {
          if (gone) return;
          const row = payload.new;
          if (!row) return;
          remote = { items: row.config?.catalog ?? [], config: row.config };
          if (row.config?.game_state) applySnapshot(row.config.game_state);
          // Someone finished the game: everyone routes to the shared end screen.
          if (row.state === 'result') {
            gone = true;
            channel.unsubscribe();
            state.channel = null;
            go('subasta-end', { fromRoom: true });
            return;
          }
          if (row.state === 'playing') render();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'subasta_registrations', filter: `room_code=eq.${code}` },
        () => { if (!gone) resolveIfAgreed(); },
      )
      .subscribe();
    state.channel = channel;
  };

  (async () => {
    if (!isRoomMode) return;
    const { data: room } = await supabase
      .from('rooms')
      .select('config')
      .eq('id', code)
      .single();
    if (!room) return;
    remote = { items: room.config?.catalog ?? [], config: room.config };
    if (room.config?.game_state) {
      applySnapshot(room.config.game_state);
    } else {
      // First entry into the game: seed players from the real room roster.
      const { data: roster } = await supabase
        .from('players')
        .select('id, name')
        .eq('room_code', code)
        .order('joined_at');
      gameState.players = (roster ?? []).map((p) => ({ ...p, money: 20, items: [], slots: 4 }));
      gameState.order = [...gameState.players.map((_, i) => i)];
      await saveRemote();
    }
    startRealtime();
    render();
  })();

  const renderGameOver = () => {
    const finish = async () => {
      if (isRoomMode) {
        await saveRemote(true);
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
  const applyResult = (playerId, price) => {
    const player = gameState.players.find((p) => p.id === playerId);
    const item = getCurrentItem();
    if (!player || !item) return;

    player.items.push({ name: item.name, cost: price });
    player.money -= price;

    // Move to next starter (player after winner)
    const winnerOrderIdx = gameState.order.indexOf(
      gameState.players.indexOf(player)
    );
    gameState.starterIndex = (winnerOrderIdx + 1) % gameState.order.length;

    if (onRegister) onRegister({ playerId, itemName: item.name, price });

    currentItemIndex++;

    // Only one player left with slots: no auction is possible, so the
    // remaining items are auto-assigned to them and the game ends.
    const autoDone = autoAssignRemaining();

    if (isRoomMode) saveRemote(autoDone);
    if (autoDone) return;
    if (!finishIfNeeded()) render();
  };

  /** Waiting-for-consensus panel: who has confirmed the proposal. */
  const renderWaitingConsensus = ({ winnerId, price }) => {
    const winner = gameState.players.find((p) => p.id === winnerId);
    const item = getCurrentItem();
    const confirmed = new Set([state.playerId]);
    consensus = { winnerId, price, confirmed };
    renderConsensusPanel(winner, item, price, confirmed);
  };

  let consensus = null;

  /** Shared waiting panel; realtime updates re-render it as confirms land. */
  const renderConsensusPanel = (winner, item, price, confirmedSet) => {
    const pending = gameState.players.filter((p) => !confirmedSet.has(p.id));
    screen.replaceChildren(
      renderTopbar(),
      el(
        'main',
        { class: 'subasta-main' },
        el(
          'div',
          { class: 'item-card consensus-card' },
          el('p', { class: 'consensus-proposal' },
            el('strong', {}, winner?.name ?? '¿?'),
            ' se queda con ',
            el('strong', {}, item?.name ?? '¿?'),
            ` por $${price}`,
          ),
          el('p', { class: 'hint' }, 'Confirma quien registró — y que todos estén de acuerdo:'),
          el(
            'div',
            { class: 'consensus-chips' },
            ...gameState.players.map((p) =>
              el(
                'span',
                { class: `order-chip${confirmedSet.has(p.id) ? ' consensus-ok' : ''}` },
                confirmedSet.has(p.id) ? '✓ ' : '',
                p.name,
              ),
            ),
          ),
          pending.length === 0
            ? el('p', { class: 'hint' }, '¡Todos de acuerdo! Resolviendo…')
            : el('p', { class: 'hint' }, `Faltan: ${pending.map((p) => p.name).join(', ')}`),
        ),
        el(
          'button',
          { class: 'btn primary register-btn', onclick: confirmConsensus },
          icons.check('ic-inline'),
          'Estoy de acuerdo',
        ),
        renderTable(),
      ),
    );
  };

  /** Confirm (or correct) the current consensus proposal as this player. */
  const confirmConsensus = async () => {
    if (!consensus) return;
    const { winnerId, price } = consensus;
    const { error } = await supabase
      .from('subasta_registrations')
      .upsert({
        room_code: code,
        item_index: currentItemIndex,
        player_id: state.playerId,
        winner_id: winnerId,
        price,
        confirmed: true,
      });
    if (error) return console.error('subasta confirm', error.message);
    // Realtime may lag or swallow own-row events: resolve directly from the
    // table too. Both paths are idempotent (applyResult guards by index).
    resolveIfAgreed();
  };

  /** Read all confirmations for the current item and resolve on full, equal
   *  agreement. Safe to call repeatedly (does not depend on local memory:
   *  a reloaded client must be able to drive the resolution too). */
  const resolveIfAgreed = async () => {
    const { data: rows, error } = await supabase
      .from('subasta_registrations')
      .select('player_id, winner_id, price, confirmed')
      .eq('room_code', code)
      .eq('item_index', currentItemIndex);
    if (error || !rows) return;
    const confirmedRows = rows.filter((r) => r.confirmed);
    if (confirmedRows.length === 0) return;

    const pairs = new Set(confirmedRows.map((r) => `${r.winner_id}:${r.price}`));
    if (pairs.size > 1) {
      consensus = null;
      renderDisagreement();
      return;
    }

    const confirmedSet = new Set(confirmedRows.map((r) => r.player_id));
    const { winner_id: winnerId, price } = confirmedRows[0];
    if (confirmedSet.size < gameState.players.length) {
      const winner = gameState.players.find((p) => p.id === winnerId);
      consensus = { winnerId, price, confirmed: confirmedSet };
      renderConsensusPanel(winner, getCurrentItem(), price, confirmedSet);
      return;
    }

    consensus = null;
    await supabase
      .from('subasta_registrations')
      .delete()
      .eq('room_code', code)
      .eq('item_index', currentItemIndex);
    applyResult(winnerId, price);
  };

  /** Consensus failed: someone registered a different winner or price. */
  const renderDisagreement = () => {
    screen.replaceChildren(
      renderTopbar(),
      el(
        'main',
        { class: 'subasta-main' },
        el(
          'div',
          { class: 'item-card consensus-card' },
          el('h2', { class: 'consensus-title' }, 'Hay una discrepancia'),
          el(
            'p',
            { class: 'hint' },
            'Se registraron resultados distintos para ', el('strong', {}, getCurrentItem()?.name ?? 'este ítem'),
            '. Hablemos y vuelvan a registrar.',
          ),
        ),
        el(
          'button',
          { class: 'btn primary register-btn', onclick: () => { consensus = null; render(); } },
          icons.edit(),
          'Registrar de nuevo',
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
    );

  const render = () => {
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
          name: p.name ?? p.id,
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

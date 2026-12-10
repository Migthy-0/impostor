import { registerScreen, go, el, topbar } from '../ui.js';
import { icons } from '../icons.js';
import { supabase, freshChannel } from '../supabase.js';
import { state, leaveRoom } from '../state.js';
import { showRegisterSheet } from '../components/register-sheet.js';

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

  const handleRegister = async () => {
    const eligiblePlayers = gameState.players
      .filter((p) => !isFull(p))
      .map((p) => ({
        id: p.id,
        name: p.name,
        money: p.money,
        full: isFull(p),
      }));

    const result = await showRegisterSheet(eligiblePlayers);

    if (result) {
      const { playerId, price } = result;
      const player = gameState.players.find((p) => p.id === playerId);
      const item = getCurrentItem();

      if (player && item) {
        // Update player state
        player.items.push({ name: item.name, cost: price });
        player.money -= price;

        // Move to next starter (player after winner)
        const winnerOrderIdx = gameState.order.indexOf(
          gameState.players.indexOf(player)
        );
        gameState.starterIndex = (winnerOrderIdx + 1) % gameState.order.length;

        // Notify parent if callback provided
        if (onRegister) {
          onRegister({ playerId, itemName: item.name, price });
        }

        // Move to next item
        currentItemIndex++;

        // Only one player left with slots: no auction is possible, so the
        // remaining items are auto-assigned to them and the game ends.
        const autoDone = autoAssignRemaining();

        // Persist the shared state so every phone repaints the same table.
        if (isRoomMode) await saveRemote(autoDone);

        if (autoDone) return;
        // Check if game is over
        if (!finishIfNeeded()) render();
      }
    }
  };

  // ---- Room mode: shared state in rooms.config.game_state + Realtime ----

  /** Serialize the local game state for the room row. */
  const snapshot = () => ({
    item_index: currentItemIndex,
    players: gameState.players.map((p) => ({
      id: p.id,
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
        el('span', { class: 'phase-badge' }, 'Fin · puro mame'),
        el(
          'div',
          { class: 'game-over-card' },
          el('h2', {}, 'Así quedaron los equipos'),
          ...gameState.players.map((p) =>
            el(
              'div',
              { class: 'squad-card' },
              el('strong', {}, p.name),
              el('span', { class: 'squad-money' }, ` · $${p.money} sobrante`),
              el(
                'div',
                { class: 'items-list' },
                ...p.items.map((it) =>
                  el('span', { class: 'mini' }, `${it.name} ($${it.cost})`)
                ),
              ),
            )
          ),
        ),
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

  const render = () => {
    screen.replaceChildren(
      el(
        'header',
        { class: 'topbar' },
        el(
          'button',
          { class: 'btn ghost back', onclick: async () => {
            if (isRoomMode) {
              await leaveRoom().catch(() => {});
              window.location.href = '/';
            } else {
              window.location.href = '/';
            }
          } },
          icons.leave(),
          'Salir',
        ),
        el('span', { class: 'topbar-title' }, 'Subasta'),
        el('span', { class: 'topbar-code' }, code),
      ),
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
      el('span', { class: 'phase-badge' }, 'Fin · puro mame'),
      el(
        'div',
        { class: 'game-over-card' },
        el('h2', {}, 'Así quedaron los equipos'),
        ...teams.map((p) =>
          el(
            'div',
            { class: 'squad-card' },
            el('strong', {}, p.name),
            el('span', { class: 'squad-money' }, ` · $${p.money} sobrante`),
            el(
              'div',
              { class: 'items-list' },
              ...p.items.map((it) => el('span', { class: 'mini' }, `${it.name} ($${it.cost})`)),
            ),
          ),
        ),
      ),
      el(
        'button',
        { class: 'btn primary', onclick: () => { window.location.href = '/'; } },
        'Volver al inicio',
      ),
    );
  })();

  return screen;
});

export {};

import { registerScreen, go, el, topbar } from '../ui.js';
import { icons } from '../icons.js';
import { showRegisterSheet } from '../components/register-sheet.js';

/**
 * Subasta game screen.
 * Shows current item, player order, live table, and register button.
 */
registerScreen('subasta-game', ({ roomCode, players, items, onRegister }) => {
  // Game state
  let currentItemIndex = 0;
  let gameState = {
    players: players.map((p) => ({
      ...p,
      money: 20,
      items: [],
      slots: 4,
    })),
    order: [...players.map((_, i) => i)],
    starterIndex: 0,
  };

  const screen = el('div', { class: 'screen subasta-screen' });

  const getCurrentItem = () => items[currentItemIndex];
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
    while (currentItemIndex < items.length && !isFull(last)) {
      const item = items[currentItemIndex++];
      last.items.push({ name: item.name, cost: 0 });
    }
    renderGameOver();
    return true;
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
        if (autoAssignRemaining()) return;

        // Check if game is over
        if (currentItemIndex >= items.length || gameState.players.every(isFull)) {
          renderGameOver();
        } else {
          render();
        }
      }
    }
  };

  const renderGameOver = () => {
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
          { class: 'btn primary', onclick: () => { window.location.href = '/'; } },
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
          { class: 'btn ghost back', onclick: () => { window.location.href = '/'; } },
          icons.leave(),
          'Salir',
        ),
        el('span', { class: 'topbar-title' }, 'Subasta'),
        el('span', { class: 'topbar-code' }, roomCode || 'DEMO'),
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

/** End-of-game placeholder (T5): shared final summary. */
registerScreen('subasta-end', () => {
  return el(
    'main',
    { class: 'screen subasta-end' },
    el('span', { class: 'phase-badge' }, 'Fin · puro mame'),
    el('button', { class: 'btn primary', onclick: () => { window.location.href = '/'; } }, 'Volver al inicio'),
  );
});

export {};

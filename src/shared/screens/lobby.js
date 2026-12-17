import { registerScreen, go, el, musicButton } from '../ui.js';
import { supabase, freshChannel } from '../supabase.js';
import { state, saveSession, leaveRoom, isRoomDeleted, startRoomHeartbeat, startHostWatch } from '../state.js';
import { icons } from '../icons.js';
import { colorFor } from '../avatar.js';
import { gameIcon } from '../components/room-ticket.js';
import { generatingOverlay } from '../components/generating-overlay.js';
import { pageInterval, clearPageInterval, pageTimeout, onPageLeave } from '../lifecycle.js';
import { catalogOverlayActive } from '../../games/subasta/config-rules.js';
import { isMode } from '../../games/basta/modes.js';
import {
  promptValid,
  configReady,
  buildDefaultConfig,
  MIN_PLAYERS,
} from '../../games/impostor/config-rules.js';
import { loadLastTheme, saveLastTheme } from '../../games/impostor/last-theme.js';
import { startRound } from '../../games/impostor/start-round.js';
import { MAX_PLAYERS } from '../rooms-list.js';
import { saveName, saveAvatar } from '../saved-name.js';
import { CARD_WARNING, guardCardPaste, isCardLike } from '../text-privacy.js';

const GAME_LABELS = { impostor: 'Impostor', subasta: 'Subasta', basta: 'Basta' };
const MIN_TO_START = MIN_PLAYERS;
const ROOM_GAMES = ['impostor', 'subasta', 'basta'];

/** Support copy under the game name (Objetos del juego). */
const GAME_TAG = {
  basta: 'La letra se sortea al empezar la ronda.',
  subasta: 'Todos tienen $20 y 4 espacios.',
};

/** Decorative sticker art for the lobby identity card (Objetos del juego).
 *  Inline, self-contained SVG parsed like the icon set does; Basta gets the
 *  notebook + letter die (A/Ñ/B), Subasta the numbered paddle + sealed lot.
 *  Hidden from assistive tech: the name and tag already carry the meaning. */
const STICKER_ART = {
  basta: `<svg viewBox="0 0 360 196" fill="none" xmlns="http://www.w3.org/2000/svg">
    <ellipse cx="180" cy="184" rx="150" ry="12" fill="#000" opacity="0.28"/>
    <g transform="rotate(-7 118 112)">
      <rect x="50" y="42" width="132" height="118" rx="10" fill="#16122e" stroke="#4dc9ff" stroke-width="2"/>
      <rect x="50" y="42" width="132" height="26" rx="10" fill="#4dc9ff"/>
      <text x="116" y="60" text-anchor="middle" font-family="system-ui" font-size="11" font-weight="900" fill="#0d0b1e" letter-spacing="1.5">CUADERNO</text>
      <g fill="#4dc9ff">
        <circle cx="62" cy="78" r="3"/><circle cx="62" cy="92" r="3"/><circle cx="62" cy="106" r="3"/><circle cx="62" cy="120" r="3"/><circle cx="62" cy="134" r="3"/>
      </g>
      <g stroke="#2a2358" stroke-width="2">
        <line x1="74" y1="80" x2="172" y2="80"/><line x1="74" y1="94" x2="172" y2="94"/>
        <line x1="74" y1="108" x2="172" y2="108"/><line x1="74" y1="122" x2="150" y2="122"/>
      </g>
      <g transform="rotate(24 158 138)">
        <rect x="150" y="132" width="34" height="7" rx="3.5" fill="#4dc9ff"/>
        <polygon points="184,132 196,135.5 184,139" fill="#d8b4fe"/>
      </g>
    </g>
    <g transform="rotate(6 258 106)">
      <polygon points="218,74 240,54 300,54 278,74" fill="#7fdcff" stroke="#0d0b1e" stroke-opacity="0.35"/>
      <polygon points="278,74 300,54 300,112 278,132" fill="#2a93c4" stroke="#0d0b1e" stroke-opacity="0.35"/>
      <rect x="218" y="74" width="60" height="58" rx="8" fill="#4dc9ff" stroke="#0d0b1e" stroke-opacity="0.4"/>
      <text x="248" y="112" text-anchor="middle" font-family="system-ui" font-size="30" font-weight="900" fill="#0d0b1e">A</text>
      <text x="270" y="60" text-anchor="middle" font-family="system-ui" font-size="16" font-weight="900" fill="#0d0b1e">Ñ</text>
      <text x="292" y="102" text-anchor="middle" font-family="system-ui" font-size="15" font-weight="900" fill="#f4f2ff">B</text>
    </g>
  </svg>`,
  subasta: `<svg viewBox="0 0 360 196" fill="none" xmlns="http://www.w3.org/2000/svg">
    <ellipse cx="180" cy="184" rx="150" ry="12" fill="#000" opacity="0.28"/>
    <g transform="rotate(8 262 118)">
      <rect x="258" y="140" width="11" height="40" rx="5" fill="#a97b0d"/>
      <circle cx="263.5" cy="104" r="40" fill="#f7c948" stroke="#a97b0d" stroke-width="2"/>
      <circle cx="263.5" cy="104" r="32" fill="none" stroke="#0d0b1e" stroke-opacity="0.25"/>
      <text x="263.5" y="113" text-anchor="middle" font-family="system-ui" font-size="26" font-weight="900" fill="#0d0b1e">12</text>
      <circle cx="236" cy="80" r="6" fill="#fff" opacity="0.35"/>
    </g>
    <g transform="rotate(-8 106 112)">
      <path d="M96 158 C96 150 104 144 112 144 L112 168 C104 168 96 162 96 158 Z" fill="#0d0b1e"/>
      <rect x="52" y="40" width="116" height="128" rx="8" fill="#1f1a45" stroke="#f7c948" stroke-width="2"/>
      <rect x="52" y="40" width="116" height="24" rx="8" fill="#f7c948"/>
      <text x="110" y="56" text-anchor="middle" font-family="system-ui" font-size="10" font-weight="900" fill="#0d0b1e" letter-spacing="1.5">LOTE</text>
      <circle cx="110" cy="40" r="6" fill="#0d0b1e" stroke="#f7c948" stroke-width="2"/>
      <circle cx="110" cy="106" r="22" fill="#f7c948"/>
      <circle cx="110" cy="106" r="22" fill="none" stroke="#a97b0d" stroke-width="2"/>
      <circle cx="110" cy="106" r="14" fill="none" stroke="#0d0b1e" stroke-width="2" stroke-opacity="0.4"/>
      <text x="110" y="112" text-anchor="middle" font-family="system-ui" font-size="14" font-weight="900" fill="#0d0b1e">$</text>
      <text x="110" y="142" text-anchor="middle" font-family="system-ui" font-size="10" font-weight="800" fill="#f4f2ff" letter-spacing="1">12</text>
    </g>
  </svg>`,
};

function stickerArt(game) {
  const raw = STICKER_ART[game];
  if (!raw) return null;
  const tpl = document.createElement('template');
  tpl.innerHTML = raw.trim();
  const svg = tpl.content?.firstElementChild ?? null;
  if (svg) {
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('data-art', game);
  }
  return svg;
}
// Read-only poll net while waiting in lobby: Basta tightens to ~2 s so a late
// or dropped realtime push never strands a guest while the host already rolled (S8).
const LOBBY_POLL_MS = 8000;
const BASTA_LOBBY_POLL_MS = 2000;

/** Guest waiting copy: Impostor avoids host wording; Subasta and Basta keep their own. */
function waitingCopy(game) {
  return game === 'impostor' ? 'Esperando a que empiece la partida…' : 'Esperando…';
}

function resolveGame(row) {
  const game = row?.config?.game ?? state.game;
  return ROOM_GAMES.includes(game) ? game : 'impostor';
}

function hasBastaLetter(row) {
  const letter = String(row?.config?.basta_letter ?? '').trim();
  return /^[A-ZÑ]$/i.test(letter);
}

/** Where a room row sends its clients: Basta leaves the lobby for the letter
 *  screen as soon as the host rolled (room stays in lobby), then plays on its
 *  own sheet and points table screens. */
function routeFromRoom(row) {
  const game = row?.config?.game ?? 'impostor';
  if (row?.state === 'playing') {
    if (game === 'subasta') return { name: 'subasta-game', params: {} };
    if (game === 'basta') return { name: 'basta-play', params: {} };
    return { name: 'countdown', params: { startedAt: row.started_at } };
  }
  if (row?.state === 'result') {
    if (game === 'subasta') return { name: 'subasta-end', params: {} };
    if (game === 'basta') return { name: 'basta-result', params: {} };
    return { name: 'result', params: {} };
  }
  if (game === 'basta' && row?.state === 'lobby' && hasBastaLetter(row)) {
    return { name: 'basta-game', params: {} };
  }
  return null;
}

const RENAME_GENERIC_ERROR = 'No se pudo cambiar el nombre. Intenta de nuevo.';
const RENAME_PROTOCOL_ERROR = 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.';
const RENAME_KNOWN_ERRORS = new Set([
  'La partida ya empezó',
  'No existe la sala',
  'Escribe tu nombre para continuar',
  'El nombre no puede tener más de 16 letras',
  'No estás en esta sala',
]);

/** Only known Spanish server messages reach the UI; technical/English errors fall back. */
function renameErrorMessage(message, attemptedName) {
  const clean = String(message ?? '').trim();
  if (/ya est[aá] en la sala/i.test(clean)) {
    return `Ya hay un ${attemptedName} en la sala. Prueba con otro.`;
  }
  if (/^hay una versión nueva del juego/i.test(clean)) return RENAME_PROTOCOL_ERROR;
  if (RENAME_KNOWN_ERRORS.has(clean)) return clean;
  return RENAME_GENERIC_ERROR;
}

/** Dev-only (?demo=rooms&lobby=blocked|ready|waiting|closed) preview states so
 *  the cartelera lobby can be checked in the browser without touching Supabase. */
function readDevDemo() {
  if (!import.meta.env?.DEV) return null;
  if (typeof location === 'undefined') return null;
  const params = new URLSearchParams(location.search);
  if (params.get('demo') !== 'rooms') return null;
  const game = ROOM_GAMES.includes(state.game) ? state.game : 'impostor';
  const modeName = params.get('lobby') || 'blocked';
  const full = [
    { id: 'demo-mari', name: 'Mari', avatar: 'star' },
    { id: 'demo-chuy', name: 'Chuy', avatar: 'pizza' },
    { id: 'demo-pau', name: 'Pau', avatar: 'ghost' },
    { id: 'demo-alex', name: 'Alex', avatar: null },
  ];
  const few = [full[0], full[3]];
  const closed = modeName === 'closed';
  const waiting = modeName === 'waiting' || closed;
  return {
    game,
    host: !waiting,
    closed,
    configured: modeName === 'ready',
    players: modeName === 'blocked' ? few : full,
  };
}

/** Live lobby: realtime subscriptions on the room row and the players table. */
registerScreen('lobby', () => {
  const devDemo = readDevDemo();
  if (devDemo) {
    state.game = devDemo.game;
    state.isHost = devDemo.host;
    state.roomCode = 'D3MO';
    state.playerId = 'demo-mari';
    state.playerName = 'Mari';
  }

  const code = state.roomCode;
  const initialGame = resolveGame(null);
  let currentGame = initialGame;

  const topbarTitle = el('span', { class: 'topbar-title' }, GAME_LABELS[initialGame]);
  const gameName = el('h1', { class: 'game-banner__name' }, GAME_LABELS[initialGame]);
  const gameIconSlot = el(
    'span',
    { class: `game-banner__icon${initialGame === 'impostor' ? ' medallion' : ''}`, 'aria-hidden': 'true' },
    gameIcon(initialGame, 'ic'),
  );
  // Impostor drops the «Eres el host» banner: the host action explains itself
  // and guests keep one short waiting line in the dock.
  const kicker = initialGame === 'impostor'
    ? null
    : el('span', { class: 'lobby-kicker' }, state.isHost ? 'Creador de la sala' : 'En espera');
  const countNum = el('span', { class: 'count-sticker__num' }, '0');
  const list = el('ul', { class: 'ticket-rows', 'aria-label': 'Jugadores en la sala' });
  const statusMsg = el('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const startHint = state.isHost ? el('p', { class: 'start-hint', role: 'status' }) : null;
  const isImpostor = initialGame === 'impostor';
  // Objetos del juego: Basta and Subasta show a decorative sticker and a
  // one-line rule tag in the identity card; Impostor keeps its medallion.
  const stickerSlot = isImpostor
    ? null
    : el('div', { class: 'game-banner__art', 'aria-hidden': 'true' }, stickerArt(initialGame));
  const tagSlot = isImpostor ? null : el('p', { class: 'game-banner__tag' }, GAME_TAG[initialGame]);

  const goConfig = () => {
    const game = resolveGame(roomRow);
    if (game === 'subasta') go('subasta-config');
    else if (game === 'basta') go('basta-config');
    else go('config');
  };

  const configTheme = state.isHost && isImpostor ? el('span', { class: 'lobby-config-theme' }, '') : null;
  const configBtn = state.isHost
    ? isImpostor
      ? el(
          'button',
          { class: 'btn lobby-config-btn', type: 'button', onclick: goConfig },
          icons.edit('ic'),
          el(
            'span',
            { class: 'lobby-config-copy' },
            el('span', { class: 'lobby-config-name' }, 'Configurar'),
            configTheme,
          ),
        )
      : el(
          'button',
          { class: 'btn primary', type: 'button', onclick: goConfig },
          icons.crown('ic'),
          el('span', {}, 'Configurar partida'),
        )
    : null;

  const startLabel = state.isHost && isImpostor ? el('span', {}, 'Iniciar partida') : null;
  const startBtn = state.isHost && isImpostor
    ? el(
        'button',
        {
          class: 'btn primary lobby-start-btn',
          type: 'button',
          'aria-disabled': 'true',
          onclick: () => startFromLobby(),
        },
        icons.crown('ic'),
        startLabel,
      )
    : null;
  const lobbyActions = state.isHost && isImpostor
    ? el('div', { class: 'lobby-actions' }, startBtn, configBtn)
    : null;

  const waitingLabel = state.isHost ? null : el('span', {}, waitingCopy(initialGame));
  const waitingChip = state.isHost
    ? null
    : el(
        'p',
        { class: 'waiting-chip' },
        icons.timer('ic'),
        waitingLabel,
      );

  const dock = el(
    'div',
    { class: 'dock', 'data-state': state.isHost ? 'blocked' : 'waiting' },
    ...(state.isHost
      ? isImpostor
        ? [startHint, lobbyActions]
        : [configBtn, startHint]
      : [waitingChip]),
  );

  const closedBtn = el(
    'button',
    { class: 'btn primary', type: 'button', onclick: () => closeToHome() },
    el('span', {}, 'Volver al inicio'),
  );
  const closedDesc = el('p', { class: 'sheet-desc', id: 'closed-desc' });
  const closedLayer = el(
    'div',
    { class: 'sheet-layer', hidden: true },
    el(
      'div',
      {
        class: 'sheet',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'closed-title',
        'aria-describedby': 'closed-desc',
      },
      el('span', { class: 'sheet-grab', 'aria-hidden': 'true' }),
      el('p', { class: 'sheet-kicker' }, icons.alert('ic'), el('span', {}, 'Aviso')),
      el('h2', { class: 'sheet-title', id: 'closed-title' }, 'Sala cerrada'),
      closedDesc,
      el('div', { class: 'sheet-actions' }, closedBtn),
    ),
  );

  let roomRow = null;
  let playerRows = [];
  let gone = false;
  let starting = false;
  let defaultConfigAttempted = false;
  let channel = null;
  let pollTimer = null;
  let pollMs = 0;
  let closedNeedsLeave = false;
  let editingName = null;
  let editDraft = '';
  let editError = '';
  let editSaving = false;
  let editInputEl = null;

  const banner = el(
    'section',
    { class: 'game-banner', 'aria-label': 'Juego de la sala' },
    el('span', { class: 'game-banner__band', 'aria-hidden': 'true' }),
    // Impostor keeps its medallion icon tile; Basta/Subasta show the sticker art.
    isImpostor ? gameIconSlot : stickerSlot,
    el(
      'span',
      { class: 'game-banner__copy' },
      el('span', { class: 'game-banner__label' }, 'Sala de'),
      gameName,
      ...(isImpostor ? [] : [tagSlot]),
    ),
    ...(isImpostor
      ? [el('span', { class: 'orn', 'aria-hidden': 'true' }, el('i'))]
      : []),
  );

  const main = el(
    'main',
    { class: 'screen lobby has-dock lobby-screen', 'data-game': initialGame },
    el(
      'nav',
      { class: 'topbar' },
      el(
        'button',
        { class: 'btn ghost back', type: 'button', onclick: () => leave() },
        icons.leave(),
        el('span', {}, 'Salir de la sala'),
      ),
      topbarTitle,
      musicButton(),
    ),
    el(
      'div',
      { class: 'stage' },
      banner,
      el(
        'section',
        { class: 'lobby-head', 'aria-label': 'Estado de la sala' },
        kicker,
        el(
          'span',
          { class: 'count-sticker' },
          countNum,
          el(
            'span',
            { class: 'count-sticker__label' },
            el('span', { class: 'count-sticker__dot', 'aria-hidden': 'true' }),
            el('span', {}, 'en sala'),
          ),
        ),
      ),
      el(
        'section',
        { class: 'players-section', 'aria-labelledby': 'players-title' },
        el('h2', { class: 'lista-title', id: 'players-title' }, 'Jugadores'),
        list,
      ),
    ),
    statusMsg,
    dock,
    closedLayer,
  );

  /** Joiners must see the same "creating" animation as the host: while the
   *  room sits in lobby with an ongoing catalog generation (fresh marker),
   *  cover the lobby with the blocking overlay for EVERYONE. The marker's
   *  bounded lifetime guarantees a failed/abandoned attempt never blocks. */
  const syncGenOverlay = (row) => {
    const generating = catalogOverlayActive(row);
    const existing = document.querySelector?.('.gen-overlay');
    if (generating && !existing) {
      document.body.append(generatingOverlay('Creando el catálogo…'));
    } else if (!generating && existing) {
      existing.remove?.();
    }
  };

  const applyGame = (row) => {
    const game = resolveGame(row);
    currentGame = game;
    main.setAttribute('data-game', game);
    topbarTitle.textContent = GAME_LABELS[game];
    gameName.textContent = GAME_LABELS[game];
    gameIconSlot.classList?.toggle?.('medallion', game === 'impostor');
    gameIconSlot.replaceChildren(gameIcon(game, 'ic'));
    if (waitingLabel) waitingLabel.textContent = waitingCopy(game);
    return game;
  };

  const playerBadge = (p) => {
    const avatarId = typeof p.avatar === 'string' && p.avatar ? p.avatar : null;
    const svg = avatarId ? icons.avatar(avatarId) : null;
    if (svg) return el('span', { class: 'player-avatar', 'aria-hidden': 'true' }, svg);
    return el(
      'span',
      { class: 'player-dot', 'aria-hidden': 'true' },
      el('span', { class: 'dot-core', style: `--av:${colorFor(p.id)}` }),
    );
  };

  const playerEditRow = (p, isHost, impostor) => {
    const input = el('input', {
      class: 'player-ticket__edit-input',
      id: 'lobby-name-input',
      type: 'text',
      inputmode: 'text',
      maxlength: 16,
      placeholder: 'Tu nombre',
      autocomplete: 'nickname',
      name: 'player-nickname',
      autocapitalize: 'none',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'done',
      ...(editError ? { 'aria-invalid': 'true', 'aria-describedby': 'lobby-name-msg' } : {}),
    });
    input.value = editDraft;
    const count = el(
      'span',
      { class: 'player-ticket__edit-count', id: 'lobby-name-count', 'aria-hidden': 'true' },
      `${editDraft.length}/16`,
    );
    const msg = el(
      'p',
      {
        class: 'status-line player-ticket__edit-msg',
        id: 'lobby-name-msg',
        role: 'status',
        'aria-live': 'polite',
      },
      ...(editError ? [icons.alert('ic'), el('span', {}, editError)] : []),
    );
    const row = el(
      'li',
      {
        class: `player-ticket player-ticket--mine player-ticket--editing${isHost ? ' player-ticket--host' : ''}`,
        style: `--av:${colorFor(p.id)}`,
        'data-state': editError ? 'error' : 'ok',
      },
      el('span', { class: 'player-ticket__band', 'aria-hidden': 'true' }),
      el(
        'div',
        { class: 'player-ticket__edit' },
        el(
          'div',
          { class: 'player-ticket__edit-row' },
          playerBadge(p),
          el(
            'div',
            { class: 'player-ticket__edit-main' },
            el('label', { class: 'player-ticket__edit-label', for: 'lobby-name-input' }, 'Tu nombre'),
            input,
          ),
          el(
            'div',
            { class: 'player-ticket__edit-acts' },
            el(
              'button',
              {
                class: 'player-ticket__edit-btn player-ticket__edit-btn--save',
                type: 'button',
                'aria-label': 'Guardar nombre',
                onclick: () => submitRename(),
              },
              icons.check('ic'),
            ),
            el(
              'button',
              {
                class: 'player-ticket__edit-btn player-ticket__edit-btn--cancel',
                type: 'button',
                'aria-label': 'Cancelar cambio',
                onclick: () => cancelRename(),
              },
              icons.x('ic'),
            ),
          ),
        ),
        el('div', { class: 'player-ticket__edit-foot' }, count, msg),
      ),
      impostor ? el('span', { class: 'suspect-pip', 'aria-hidden': 'true' }) : null,
    );
    input.addEventListener('input', () => {
      editDraft = input.value;
      count.textContent = `${editDraft.length}/16`;
      if (editError) {
        editError = '';
        input.removeAttribute('aria-invalid');
        input.removeAttribute('aria-describedby');
        row.setAttribute('data-state', 'ok');
        msg.replaceChildren();
      }
    });
    guardCardPaste(input, () => {
      editError = CARD_WARNING;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'lobby-name-msg');
      row.setAttribute('data-state', 'error');
      msg.replaceChildren(icons.alert('ic'), el('span', {}, CARD_WARNING));
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault?.();
        submitRename();
      } else if (event.key === 'Escape') {
        event.preventDefault?.();
        cancelRename();
      }
    });
    editInputEl = input;
    return row;
  };

  const playerRow = (p, hostId, game = currentGame, canRename = false) => {
    const isHost = p.id === hostId;
    const impostor = game === 'impostor';
    const mine = canRename && p.id === state.playerId;
    if (mine && editingName === p.id) return playerEditRow(p, isHost, impostor);
    const stub = isHost
      ? el(
          'span',
          {
            class: 'player-ticket__stub player-ticket__stub--host',
            ...(impostor ? { 'aria-hidden': 'true' } : {}),
          },
          icons.crown('ic'),
          impostor ? null : el('span', { class: 'player-ticket__tag' }, 'Creador'),
        )
      : el(
          'span',
          { class: 'player-ticket__stub', ...(impostor ? { 'aria-hidden': 'true' } : {}) },
          icons.users('ic'),
          impostor ? null : el('span', { class: 'sr-only' }, 'Jugador'),
        );
    const main = mine
      ? el(
          'button',
          {
            class: 'player-ticket__main player-ticket__tap',
            type: 'button',
            'aria-label': `${p.name}, cambiar tu nombre`,
            onclick: () => beginRename(p),
          },
          playerBadge(p),
          el(
            'span',
            { class: 'player-ticket__name mine-name' },
            p.name,
            icons.edit('ic'),
          ),
        )
      : el(
          'span',
          { class: 'player-ticket__main' },
          playerBadge(p),
          el('span', { class: 'player-ticket__name' }, p.name),
        );
    return el(
      'li',
      {
        class: `player-ticket${isHost ? ' player-ticket--host' : ''}${mine ? ' player-ticket--mine' : ''}`,
        style: `--av:${colorFor(p.id)}`,
      },
      el('span', { class: 'player-ticket__band', 'aria-hidden': 'true' }),
      main,
      stub,
      impostor ? el('span', { class: 'suspect-pip', 'aria-hidden': 'true' }) : null,
    );
  };

  const setHostHint = (icon, text, ready = false) => {
    if (!startHint) return;
    startHint.className = ready ? 'start-hint start-hint--ready' : 'start-hint';
    if (text) startHint.replaceChildren(icon, el('span', {}, text));
    else startHint.replaceChildren();
  };

  const highlightConfig = () => {
    if (!configBtn) return;
    configBtn.classList?.add('is-highlight');
    configBtn.focus?.();
  };

  /** The dock's secondary action names the theme that will be dealt. */
  const paintConfigTheme = () => {
    if (!configTheme) return;
    const raw = roomRow?.config?.custom_category;
    const theme = promptValid(raw) ? raw.trim() : '';
    configTheme.textContent = theme ? ` · ${theme}` : '';
  };

  /**
   * Fresh Impostor rooms start with a usable default config (last used theme
   * or the first quick chip) so the host can start with one tap. Written at
   * most once per lobby visit and never over a valid saved theme.
   */
  const ensureDefaultConfig = (row) => {
    if (defaultConfigAttempted || gone || starting) return;
    if (!state.isHost) return;
    if (row?.state && row.state !== 'lobby') return;
    const game = resolveGame(row);
    if (game === 'impostor') {
      if (promptValid(row?.config?.custom_category)) return;
      defaultConfigAttempted = true;
      const config = buildDefaultConfig({
        lastTheme: loadLastTheme(),
        recentWords: row?.config?.recent_words,
        game: row?.config?.game ?? 'impostor',
      });
      (async () => {
        try {
          const { error } = await supabase
            .from('rooms')
            .update({ config })
            .eq('id', code);
          if (error || gone) return;
          // The server row keeps the whole config; adopt it locally right away so
          // the host does not wait for the realtime echo to enable Iniciar.
          if (roomRow && !promptValid(roomRow.config?.custom_category)) {
            roomRow = { ...roomRow, config };
            render();
          }
        } catch {
          // Without a valid theme the start gate stays closed and explains it.
        }
      })();
      return;
    }
    if (game === 'basta') {
      if (isMode(row?.config?.basta_mode)) return;
      defaultConfigAttempted = true;
      const config = { ...(row?.config ?? {}), game: 'basta', basta_mode: 'trad' };
      (async () => {
        try {
          const { error } = await supabase
            .from('rooms')
            .update({ config })
            .eq('id', code);
          if (error || gone) return;
          if (roomRow && !isMode(roomRow.config?.basta_mode)) {
            roomRow = { ...roomRow, config };
            render();
          }
        } catch {
          // Without a saved mode the setup screen still defaults safely to trad.
        }
      })();
    }
  };

  const updateDock = (count) => {
    const missing = Math.max(0, MIN_TO_START - count);
    const gameKey = resolveGame(roomRow);
    paintConfigTheme();
    if (state.isHost && startHint) {
      if (isImpostor) {
        const config = roomRow?.config;
        const hasTheme = promptValid(config?.custom_category);
        const ready = configReady(config, count);
        const canStart = !starting && missing === 0 && ready;
        if (startBtn) {
          if (canStart) startBtn.removeAttribute?.('aria-disabled');
          else startBtn.setAttribute('aria-disabled', 'true');
          if (!starting && startLabel) startLabel.textContent = 'Iniciar partida';
        }
        if (missing > 0) {
          const label = missing === 1 ? 'Falta 1 jugador' : `Faltan ${missing} jugadores`;
          setHostHint(icons.users('ic'), `${label} para empezar`);
        } else if (!hasTheme) {
          setHostHint(icons.alert('ic'), 'Primero elige el tema');
        } else if (!ready) {
          setHostHint(icons.alert('ic'), 'Demasiados impostores para la experiencia de juego');
        } else {
          setHostHint(icons.check('ic'), `${count} en sala · mínimo ${MIN_TO_START}`, true);
        }
        if (ready && configBtn) configBtn.classList?.remove('is-highlight');
        dock.setAttribute?.('data-state', canStart ? 'ready' : 'blocked');
      } else {
        if (missing > 0) {
          const label = missing === 1 ? 'Falta 1 jugador' : `Faltan ${missing} jugadores`;
          startHint.className = 'start-hint';
          startHint.replaceChildren(icons.users('ic'), el('span', {}, `${label} para empezar`));
        } else {
          startHint.className = 'start-hint start-hint--ready';
          startHint.replaceChildren(
            icons.check('ic'),
            el('span', {}, `${count} en sala · mínimo ${MIN_TO_START}`),
          );
        }
        dock.setAttribute?.('data-state', missing > 0 ? 'blocked' : 'ready');
      }
    }
    const game = GAME_LABELS[gameKey];
    if (gameKey === 'impostor') {
      let suffix = '';
      if (state.isHost) {
        const config = roomRow?.config;
        if (missing > 0) suffix = ` Faltan ${missing} para empezar.`;
        else if (!promptValid(config?.custom_category)) suffix = ' Primero elige el tema.';
        else if (!configReady(config, count)) suffix = ' Demasiados impostores para la experiencia de juego.';
        else suffix = ' Listo para empezar.';
      }
      statusMsg.textContent = `Lobby de ${game}. ${count} en sala.${suffix}`;
    } else if (!state.isHost) {
      statusMsg.textContent = `Lobby de ${game}. Ya estás dentro. Esperando…`;
    } else if (missing > 0) {
      statusMsg.textContent = `Lobby de ${game}. ${count} en sala. Tú creaste la sala y faltan ${missing} para empezar.`;
    } else {
      statusMsg.textContent = `Lobby de ${game}. ${count} en sala. Listo para empezar.`;
    }
  };

  function startFromLobby() {
    if (!state.isHost || !isImpostor || starting || gone) return;
    const count = playerRows.length;
    const config = roomRow?.config;
    const missing = Math.max(0, MIN_TO_START - count);
    const hasTheme = promptValid(config?.custom_category);
    if (missing > 0 || !hasTheme || !configReady(config, count)) {
      updateDock(count);
      if (missing === 0) {
        if (!hasTheme) setHostHint(icons.alert('ic'), 'Primero elige el tema');
        highlightConfig();
      }
      return;
    }
    starting = true;
    if (startLabel) startLabel.textContent = 'Repartiendo…';
    startBtn.setAttribute('aria-disabled', 'true');
    setHostHint(null, '');
    statusMsg.textContent = 'Repartiendo roles y palabras…';

    (async () => {
      const result = await startRound(code);
      if (gone) return;
      if (!result.ok) {
        starting = false;
        if (startLabel) startLabel.textContent = 'Iniciar partida';
        updateDock(playerRows.length);
        setHostHint(icons.alert('ic'), result.hint);
        return;
      }
      gone = true;
      if (pollTimer !== null) {
        clearPageInterval(pollTimer);
        pollTimer = null;
      }
      channel?.unsubscribe?.();
      state.channel = null;
      document.querySelector?.('.gen-overlay')?.remove?.();
      saveLastTheme(roomRow?.config?.custom_category);
      go('countdown', { startedAt: result.startedAt });
    })();
  }

  const beginRename = (p) => {
    if (roomRow?.state !== 'lobby' || editSaving) return;
    editingName = p.id;
    editDraft = p.name ?? '';
    editError = '';
    editSaving = false;
    render();
    editInputEl?.focus?.();
  };

  const cancelRename = () => {
    if (!editingName || editSaving) return;
    editingName = null;
    editDraft = '';
    editError = '';
    editSaving = false;
    render();
  };

  const applyLocalRename = (oldId, name, avatar) => {
    const own = playerRows.find((p) => p.id === oldId);
    const nextAvatar = avatar ?? own?.avatar ?? null;
    editSaving = false;
    editingName = null;
    editDraft = '';
    editError = '';
    state.playerName = name;
    state.playerAvatar = nextAvatar;
    saveName(name);
    saveAvatar(nextAvatar);
    playerRows = playerRows.map((p) => (p.id === oldId ? { ...p, name, avatar: nextAvatar } : p));
    render();
  };

  const submitRename = async () => {
    if (!editingName || editSaving) return;
    const oldId = editingName;
    const raw = String(editInputEl?.value ?? editDraft);
    const name = raw.trim();
    editDraft = raw;
    if (!name) {
      editError = 'Escribe tu nombre para continuar';
      render();
      editInputEl?.focus?.();
      return;
    }
    if (isCardLike(raw) || isCardLike(name)) {
      editError = CARD_WARNING;
      render();
      editInputEl?.focus?.();
      return;
    }
    if (name.length > 16) {
      editError = 'El nombre no puede tener más de 16 letras';
      render();
      editInputEl?.focus?.();
      return;
    }
    const own = playerRows.find((p) => p.id === oldId);
    const currentAvatar = typeof own?.avatar === 'string' && own.avatar
      ? own.avatar
      : (typeof state.playerAvatar === 'string' && state.playerAvatar ? state.playerAvatar : null);
    // Dev preview (?demo=rooms): apply locally so the artboard flow works offline.
    if (devDemo) {
      applyLocalRename(oldId, name, currentAvatar);
      return;
    }
    editSaving = true;
    let result;
    try {
      result = await supabase.rpc('rename_player', {
        p_code: code,
        p_name: name,
        p_avatar: currentAvatar,
      });
    } catch {
      if (gone) return;
      editSaving = false;
      editError = RENAME_GENERIC_ERROR;
      render();
      editInputEl?.focus?.();
      return;
    }
    if (gone) return;
    if (result?.error) {
      editSaving = false;
      editError = renameErrorMessage(result.error.message, name);
      render();
      editInputEl?.focus?.();
      return;
    }
    applyLocalRename(oldId, name, currentAvatar);
  };

  const render = () => {
    if (gone) return;
    const canRename = roomRow?.state === 'lobby';
    if (!canRename) {
      editingName = null;
      editDraft = '';
      editError = '';
      editSaving = false;
    }
    editInputEl = null;
    state.room = roomRow;
    state.roomPlayers = playerRows;
    const game = applyGame(roomRow);
    const count = playerRows.length;
    countNum.textContent = `${count} / ${MAX_PLAYERS}`;
    const hostId = roomRow?.host_id;
    // While editing, keep the own card first so it spans the full width and the
    // other players compact into one three-column row underneath.
    const ordered = editingName
      ? [...playerRows].sort((a, b) => (
        a.id === editingName ? -1 : b.id === editingName ? 1 : 0
      ))
      : playerRows;
    const rows = ordered.map((p) => playerRow(p, hostId, game, canRename));
    list.className = editingName ? 'ticket-rows ticket-rows--editing' : 'ticket-rows';
    list.replaceChildren(...rows);
    updateDock(count);
  };

  const closeClosed = () => {
    closedLayer.hidden = true;
    closedLayer.setAttribute?.('hidden', '');
    document.removeEventListener?.('keydown', onClosedKeydown);
  };

  const closeToHome = () => {
    if (closedLayer.hidden) return;
    closeClosed();
    const finish = () => go('home');
    if (closedNeedsLeave) {
      closedNeedsLeave = false;
      leaveRoom().finally(finish);
    } else {
      finish();
    }
  };

  const onClosedKeydown = (event) => {
    if (event.key !== 'Escape' || closedLayer.hidden) return;
    event.preventDefault?.();
    closeToHome();
  };

  const showClosed = ({ needsLeave = false } = {}) => {
    gone = true;
    if (pollTimer !== null) {
      clearPageInterval(pollTimer);
      pollTimer = null;
    }
    channel?.unsubscribe?.();
    state.channel = null;
    document.querySelector?.('.gen-overlay')?.remove?.();
    closedNeedsLeave = needsLeave;
    closedLayer.hidden = false;
    closedLayer.removeAttribute?.('hidden');
    closedDesc.textContent = currentGame === 'impostor'
      ? 'La sala se cerró.'
      : 'Quien creó la sala salió de la sala.';
    if (currentGame === 'impostor') {
      if (waitingChip) {
        waitingChip.hidden = true;
        waitingChip.replaceChildren?.();
      }
      statusMsg.textContent = 'Sala cerrada.';
    } else {
      statusMsg.textContent = 'Sala cerrada. Quien creó la sala salió de la sala.';
    }
    document.addEventListener?.('keydown', onClosedKeydown);
    closedBtn.focus?.();
  };

  closedLayer.addEventListener('click', (event) => {
    if (event.target === closedLayer) closeToHome();
  });

  const resetSessionSoft = () => {
    state.playerId = null;
    state.playerName = state.playerName; // keep the name for the next game
    state.roomCode = null;
    state.isHost = false;
    state.room = null;
    state.roomPlayers = [];
  };

  const leave = () => {
    gone = true;
    clearPageInterval(pollTimer);
    pollTimer = null;
    document.removeEventListener?.('keydown', onClosedKeydown);
    document.querySelector?.('.gen-overlay')?.remove?.();
    leaveRoom().finally(() => go('home'));
  };

  onPageLeave(() => {
    if (pollTimer !== null) clearPageInterval(pollTimer);
    pollTimer = null;
    document.removeEventListener?.('keydown', onClosedKeydown);
  });

  // Poll fallback: mobile browsers freeze websockets in the background, so a
  // joiner could sit in the lobby forever while the room already started
  // (Ale's stuck-joiner bug). The realtime channel stays the fast path; this
  // read-only poll is the net underneath it.
  const pollRoom = async () => {
    if (gone) {
      clearPageInterval(pollTimer);
      return;
    }
    const { data: row } = await supabase
      .from('rooms')
      .select('state, config, started_at')
      .eq('id', code)
      .maybeSingle();
    if (!row) {
      localStorage.removeItem('impostor:session');
      resetSessionSoft();
      showClosed({ needsLeave: false });
      return;
    }
    syncGenOverlay(row);
    const route = routeFromRoom(row);
    if (route) {
      gone = true;
      clearPageInterval(pollTimer);
      pollTimer = null;
      channel.unsubscribe();
      state.channel = null;
      go(route.name, route.params);
    }
  };

  /** Pick the poll cadence for the room's game, restarting only when it changes. */
  const syncPollInterval = (game) => {
    const nextMs = game === 'basta' ? BASTA_LOBBY_POLL_MS : LOBBY_POLL_MS;
    if (pollTimer !== null && pollMs === nextMs) return;
    if (pollTimer !== null) clearPageInterval(pollTimer);
    pollMs = nextMs;
    pollTimer = pageInterval(pollRoom, pollMs);
  };

  if (devDemo) {
    roomRow = {
      id: 'D3MO',
      state: 'lobby',
      config: {
        game: devDemo.game,
        ...(devDemo.configured
          ? { category: 'custom', custom_category: 'Animales', custom_level: 'easy', impostors: 1 }
          : {}),
      },
      host_id: devDemo.players[0].id,
      started_at: null,
    };
    playerRows = devDemo.players;
    render();
    if (devDemo.closed) showClosed({ needsLeave: false });
    return main;
  }

  channel = freshChannel(`room:${code}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
      (payload) => {
        // A previous branch (poll, initial fetch, or an earlier event) already
        // routed away from the lobby: ignore any stale realtime event so it can
        // never re-launch the countdown on a later screen.
        if (gone) return;
        // Host destroyed the room (or it vanished): show the closed notice.
        if (isRoomDeleted(payload)) {
          localStorage.removeItem('impostor:session');
          resetSessionSoft();
          showClosed({ needsLeave: false });
          return;
        }
        const prevRoom = roomRow;
        roomRow = payload.new;
        syncPollInterval(resolveGame(roomRow));
        syncGenOverlay(roomRow);
        // Any state beyond lobby means the room moved on (host started the
        // game or a tally landed): route ONE last time, then fully shut the
        // lobby down so stale events and the poll fallback never re-launch it.
        const route = routeFromRoom(roomRow);
        if (route) {
          gone = true;
          clearPageInterval(pollTimer);
          pollTimer = null;
          channel.unsubscribe();
          state.channel = null;
          go(route.name, route.params);
          return;
        }
        // The host's heartbeat only touches last_seen every 30 s; repainting the
        // whole list for it makes every row re-animate (the blink). Skip that case.
        const { last_seen: _a, ...before } = prevRoom ?? {};
        const { last_seen: _b, ...after } = roomRow ?? {};
        if (prevRoom && JSON.stringify(before) === JSON.stringify(after)) return;
        render();
        ensureDefaultConfig(roomRow);
      },
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'players', filter: `room_code=eq.${code}` },
      async () => {
        ({ data: playerRows } = await supabase
          .from('players')
          .select('id, name, avatar')
          .eq('room_code', code)
          .order('joined_at'));
        render();
      },
    )
    .subscribe();
  state.channel = channel;
  // Host proves the room is alive; stopping happens on every navigation.
  if (state.isHost) startRoomHeartbeat(code);
  else {
    startHostWatch(code, () => {
      if (gone) return;
      showClosed({ needsLeave: true });
    });
  }

  syncPollInterval(currentGame);

  (async () => {
    const [{ data: room }, { data: players }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', code).single(),
      supabase.from('players').select('id, name, avatar').eq('room_code', code).order('joined_at'),
    ]);
    // The realtime channel may have already routed us away while this fetch was
    // in flight: only the first route wins.
    if (gone) return;
    if (!room) {
      // Room already gone (host destroyed it before we fetched).
      localStorage.removeItem('impostor:session');
      resetSessionSoft();
      showClosed({ needsLeave: false });
      return;
    }
    roomRow = room;
    playerRows = players ?? [];
    syncPollInterval(resolveGame(room));
    render();
    syncGenOverlay(room);
    ensureDefaultConfig(room);
    const route = routeFromRoom(room);
    if (route) {
      gone = true;
      clearPageInterval(pollTimer);
      pollTimer = null;
      channel.unsubscribe();
      state.channel = null;
      go(route.name, route.params);
    }
  })();

  return main;
});

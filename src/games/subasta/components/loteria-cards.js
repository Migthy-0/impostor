/**
 * «Las mesas» (Subasta end screen): one table per player with their characters
 * and the five criteria notes the AI wrote for each one.
 *
 * Visual spec: design/subasta-veredicto/01-mesas.html (Ale's handoff). The
 * notes are the AI's private verdict, revealed only here: no money, no sums,
 * no ranking and no computed winner. Before the result every phone shows the
 * kicker and a synchronized 3-2-1 countdown; when it hits zero every table,
 * the criteria legend and the exit actions appear at once. There is no
 * headline text after the kicker. A note that never arrived (demo game, the
 * RPC not deployed yet, a character the AI left out) is a «—», never an error.
 */

import { el } from '../../../shared/ui.js';
import { icons } from '../../../shared/icons.js';
import { avatarBadge } from '../../../shared/avatars.js';

/** Ale's skill criteria, in the order the columns and the key card use. */
export const CRITERIA = [
  { key: 'aura', letter: 'A', label: 'Aura', cls: 'c-a' },
  { key: 'trayectoria', letter: 'T', label: 'Trayectoria e Historia', cls: 'c-t' },
  { key: 'utilidad', letter: 'U', label: 'Utilidad Real / Práctica', cls: 'c-u' },
  { key: 'quimica', letter: 'Q', label: 'Química / Escenas y Comedia', cls: 'c-q' },
  { key: 'legado', letter: 'L', label: 'Legado / Impacto', cls: 'c-l' },
];

/** Trim, lowercase and drop accents: «Cápsula Hoi-Poi» == « capsula hoi-poi ». */
const foldName = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();

/** The score row of one character, or null when the AI never sent one. */
const rowFor = (scores, name) => {
  if (!Array.isArray(scores) || scores.length === 0) return null;
  const key = foldName(name);
  if (!key) return null;
  return scores.find((row) => foldName(row?.name) === key) ?? null;
};

/** One note with exactly one decimal; anything missing or junk is a «—». */
const note = (row, key) => {
  const raw = row?.[key];
  if (raw === null || raw === undefined || raw === '') return '—';
  const value = typeof raw === 'number' ? raw : Number.parseFloat(raw);
  return Number.isFinite(value) ? value.toFixed(1) : '—';
};

/** The criteria key card: the five letters and what they mean. */
const keyCard = () =>
  el(
    'section',
    { class: 'key-card', 'aria-labelledby': 'criteria-title' },
    el('h2', { id: 'criteria-title' }, 'Los 5 criterios'),
    el(
      'ul',
      { class: 'legend' },
      ...CRITERIA.map((c) =>
        el(
          'li',
          {},
          el('span', { class: `letter ${c.cls}`, 'aria-hidden': 'true' }, c.letter),
          c.label,
        ),
      ),
    ),
  );

/** One player's table: who they are, how many characters, and their notes. */
const mesa = (team, scores) => {
  const chars = Array.isArray(team?.items) ? team.items : [];
  return el(
    'article',
    { class: 'mesa' },
    el(
      'div',
      { class: 'mesa-head' },
      avatarBadge({ id: team.id ?? team.name, avatar: team.avatar }, { el, icons }),
      el('h2', { class: 'mesa-name' }, team.name),
      el(
        'span',
        { class: 'mesa-count' },
        `${chars.length} ${chars.length === 1 ? 'personaje' : 'personajes'}`,
      ),
    ),
    el(
      'table',
      { class: 'chars' },
      el('caption', { class: 'sr-only' },
        `Personajes de ${team.name} y su nota en los 5 criterios`),
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          el('th', { scope: 'col' }, 'Personaje'),
          ...CRITERIA.map((c) =>
            el(
              'th',
              { scope: 'col' },
              el('abbr', { class: c.cls, title: c.label }, c.letter),
            ),
          ),
        ),
      ),
      el(
        'tbody',
        {},
        ...chars.map((item) => {
          const row = rowFor(scores, item?.name);
          return el(
            'tr',
            {},
            el('td', { class: 'cname' }, item?.name ?? '—'),
            ...CRITERIA.map((c) => el('td', { class: 'note' }, note(row, c.key))),
          );
        }),
      ),
    ),
  );
};

/** Countdown length used when the host stamps rooms.config.reveal_at. */
export const REVEAL_COUNTDOWN_MS = 5000;
/** Each of the 3, 2, 1 numbers lasts one third of the countdown. */
const COUNTDOWN_STEP_MS = Math.ceil(REVEAL_COUNTDOWN_MS / 3);

/** Parse an ISO/number reveal timestamp into epoch ms, or NaN when invalid. */
const revealTargetMs = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value === 'string' && value.trim()) return Date.parse(value);
  return Number.NaN;
};

const countdownNumber = (remainingMs) => {
  if (remainingMs > COUNTDOWN_STEP_MS * 2) return 3;
  if (remainingMs > COUNTDOWN_STEP_MS) return 2;
  return 1;
};

/**
 * @param {Array<{id?: string, name: string, avatar?: string|null, items?: Array<{name: string}>}>} teams
 *   Players in room order (never sorted by score) with the characters they won.
 * @param {Array<{name: string, aura?: number, trayectoria?: number, utilidad?: number, quimica?: number, legado?: number}>} [scores]
 *   Rows from `subasta_scores(p_code)`; omitted in demo mode (all «—»).
 * @param {object} [options]
 * @param {string|number} [options.revealAt] shared absolute timestamp
 *   (`rooms.config.reveal_at`); absent/invalid or already past shows the
 *   tables immediately instead of blocking.
 * @param {boolean} [options.reducedMotion=false] skip the countdown and show
 *   every table immediately, without timers (prefers-reduced-motion).
 * @param {() => number} [options.now] injectable clock.
 * @param {(fn: Function, ms: number) => any} [options.schedule] injectable timer.
 * @param {(id: any) => void} [options.cancel] injectable timer cleanup.
 * @param {HTMLElement|null} [options.actions] exit actions mounted together
 *   with the tables at reveal time.
 * @returns {HTMLElement}
 */
export function loteriaCards(teams = [], scores = [], options = {}) {
  const list = Array.isArray(teams) ? teams : [];
  const opts = options ?? {};
  const reducedMotion = opts.reducedMotion === true;
  const schedule = typeof opts.schedule === 'function'
    ? opts.schedule
    : (fn, ms) => setTimeout(fn, ms);
  const cancel = typeof opts.cancel === 'function'
    ? opts.cancel
    : (id) => clearTimeout(id);
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const actions = opts.actions ?? null;

  const headline = el(
    'header',
    { class: 'headline' },
    el('p', { class: 'headline-kicker kicker-accent' }, 'Y el ganador es…'),
  );
  const root = el('div', { class: 'subasta-end-main' });
  const targetMs = revealTargetMs(opts.revealAt);
  let revealed = false;
  let timerId = null;

  const showTables = () => {
    if (revealed) return;
    revealed = true;
    if (timerId !== null) {
      cancel(timerId);
      timerId = null;
    }
    const mesas = el(
      'section',
      { class: 'mesas', 'aria-label': 'Personajes y criterios de cada jugador' },
      ...list.map((team) => mesa(team, scores)),
    );
    root.replaceChildren(
      headline,
      keyCard(),
      mesas,
      ...(actions ? [actions] : []),
    );
  };

  if (reducedMotion || !Number.isFinite(targetMs) || targetMs <= now()) {
    showTables();
    return root;
  }

  const countEl = el(
    'div',
    { class: 'countdown subasta-reveal-count', role: 'timer', 'aria-live': 'assertive' },
    '3',
  );
  root.replaceChildren(
    headline,
    el('div', { class: 'subasta-reveal' }, countEl),
  );

  let shown = null;
  const tick = () => {
    timerId = null;
    if (revealed) return;
    const remaining = targetMs - now();
    if (remaining <= 0) {
      showTables();
      return;
    }
    const num = countdownNumber(remaining);
    if (num !== shown) {
      shown = num;
      countEl.textContent = String(num);
    }
    const boundary = num === 3 ? COUNTDOWN_STEP_MS * 2 : num === 2 ? COUNTDOWN_STEP_MS : 0;
    timerId = schedule(tick, Math.max(1, remaining - boundary));
  };
  tick();
  return root;
}

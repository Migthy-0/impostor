/**
 * «Las mesas» (Subasta end screen): one table per player with their characters
 * and the five criteria notes the AI wrote for each one.
 *
 * Visual spec: design/subasta-veredicto/01-mesas.html (Ale's handoff). The
 * notes are the AI's private verdict, revealed only here: no money, no sums,
 * no ranking and no computed winner — the debate happens outside the app. A
 * note that never arrived (demo game, the RPC not deployed yet, a character the
 * AI left out) is a «—», never an error.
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

/**
 * @param {Array<{id?: string, name: string, avatar?: string|null, items?: Array<{name: string}>}>} teams
 *   Players in room order (never sorted by score) with the characters they won.
 * @param {Array<{name: string, aura?: number, trayectoria?: number, utilidad?: number, quimica?: number, legado?: number}>} [scores]
 *   Rows from `subasta_scores(p_code)`; omitted in demo mode (all «—»).
 * @returns {HTMLElement}
 */
export function loteriaCards(teams = [], scores = []) {
  const list = Array.isArray(teams) ? teams : [];
  return el(
    'div',
    { class: 'subasta-end-main' },
    el(
      'header',
      { class: 'headline' },
      el('p', { class: 'headline-kicker kicker-accent' }, 'Y el ganador es…'),
      el('h1', { class: 'headline-title' }, '¡Que empiece el debate!'),
    ),
    keyCard(),
    el(
      'section',
      { class: 'mesas', 'aria-label': 'Personajes y criterios de cada jugador' },
      ...list.map((team) => mesa(team, scores)),
    ),
  );
}

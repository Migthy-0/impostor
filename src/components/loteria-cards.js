/**
 * Lottery-card end summary for the Subasta game: one card per player with
 * their items in a 2x2 grid. Shared by the demo game-over and the shared
 * room end screen. Visual spec: design/subasta-final/03-cartas-loteria.html.
 */

import { el } from '../ui.js';
import { colorFor } from '../avatar.js';

/**
 * @param {Array<{id?: string, name: string, money: number, items: Array<{name: string, cost: number}>}>} teams
 * @returns {HTMLElement}
 */
export function loteriaCards(teams) {
  const spent = (t) => 20 - (t.money ?? 0);
  // div, not main: hosts wrap it (demo game-over screen and subasta-end are
  // both <main> already).
  return el(
    'div',
    { class: 'subasta-main subasta-end-main' },
    el(
      'div',
      { class: 'headline' },
      el('span', { class: 'headline-kicker kicker-accent' }, 'Fin · puro mame'),
      el('h1', { class: 'headline-title' }, 'Las cartas ganadoras'),
      el('p', { class: 'headline-sub' }, 'Tu tabla de la lotería, armada a ofertas'),
    ),
    ...teams.map((t) =>
      el(
        'section',
        { class: 'lcard' },
        el(
          'div',
          { class: 'lcard-head' },
          el('span', {
            class: 'player-dot',
            'aria-hidden': 'true',
            style: `background:${colorFor(t.id ?? t.name)}`,
          }),
          el('span', { class: 'lcard-name' }, t.name),
          el('span', { class: 'lcard-money' }, `$${spent(t)} gastados`),
        ),
        el(
          'div',
          { class: 'lcard-grid' },
          ...t.items.map((it) =>
            el(
              'div',
              { class: 'cell' },
              el('span', { class: 'cell-name' }, it.name),
              el(
                'span',
                { class: 'cell-cost' },
                it.cost > 0 ? `$${it.cost}` : 'regalado',
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

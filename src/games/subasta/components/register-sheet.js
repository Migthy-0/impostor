/**
 * RegisterSheet — Bottom sheet (mobile) / centered dialog (desktop) for registering
 * who won an auction item and at what price.
 */

import { el } from '../../../shared/ui.js';
import { icons } from '../../../shared/icons.js';
import { avatarBadge } from '../../../shared/avatars.js';
import { PriceStepper } from './price-stepper.js';

/**
 * @param {object} opts
 * @param {Array<{id: string, name: string, avatar?: string|null, money: number, full: boolean}>} opts.players
 * @param {(playerId: string, price: number) => void} opts.onConfirm
 * @param {() => void} opts.onCancel
 * @returns {HTMLElement}
 */
export function RegisterSheet({ players, onConfirm, onCancel }) {
  let selectedPlayer = null;
  let price = 1;

  const overlay = el('div', { class: 'register-overlay', onclick: (e) => {
    if (e.target === overlay) onCancel();
  }});

  const sheet = el('div', { class: 'register-sheet' });

  const renderPlayers = () => {
    return players.map((p) =>
      el(
        'button',
        {
          type: 'button',
          class: `player-chip${selectedPlayer === p.id ? ' selected' : ''}${p.full ? ' disabled' : ''}`,
          disabled: p.full,
          'aria-pressed': selectedPlayer === p.id,
          onclick: () => {
            if (p.full) return;
            selectedPlayer = p.id;
            price = 1;
            render();
          },
        },
        avatarBadge(p, { el, icons }),
        p.name,
        p.full ? el('span', { class: 'player-chip-full' }, '(lleno)') : null,
      )
    );
  };

  const getSelectedPlayer = () => players.find((p) => p.id === selectedPlayer);

  const render = () => {
    const selected = getSelectedPlayer();
    const maxMoney = selected?.money ?? 1;

    const stepper = PriceStepper({
      value: price,
      min: 1,
      max: maxMoney,
      onChange: (v) => { price = v; },
    });

    sheet.replaceChildren(
      el('h2', { class: 'register-title' }, '¿Quién se lo quedó?'),
      el('div', { class: 'player-chips' }, ...renderPlayers()),
      el('div', { class: 'register-section' },
        el('p', { class: 'register-label' }, '¿Por cuánto?'),
        stepper,
      ),
      el('div', { class: 'register-actions' },
        el(
          'button',
          { type: 'button', class: 'btn register-cancel', onclick: onCancel },
          'Volver',
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'btn primary register-confirm',
            disabled: !selectedPlayer,
            onclick: () => {
              if (selectedPlayer) onConfirm(selectedPlayer, price);
            },
          },
          'Confirmar',
        ),
      ),
    );
  };

  render();
  overlay.append(sheet);

  // Focus trap: focus first interactive element
  requestAnimationFrame(() => {
    const firstBtn = sheet.querySelector('button:not(:disabled)');
    firstBtn?.focus();
  });

  return overlay;
}

/**
 * Shows the register sheet as a modal overlay.
 * @returns {Promise<{playerId: string, price: number} | null>}
 */
export function showRegisterSheet(players) {
  return new Promise((resolve) => {
    const sheet = RegisterSheet({
      players,
      onConfirm: (playerId, price) => {
        sheet.remove();
        resolve({ playerId, price });
      },
      onCancel: () => {
        sheet.remove();
        resolve(null);
      },
    });
    document.body.append(sheet);
  });
}

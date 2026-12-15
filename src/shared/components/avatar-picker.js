/**
 * IconGallery — the player avatar picker (name screen). A compact grid of our
 * own neon icons with radio-group semantics: tap or arrow through them, one
 * icon or none at all (no icon keeps the classic colored dot in the rooms).
 */

import { el } from '../ui.js';
import { icons } from '../icons.js';
import { AVATAR_IDS, AVATAR_LABELS, normalizeAvatar } from '../avatars.js';

/**
 * @param {object} [opts]
 * @param {string|null} [opts.value] remembered icon id (preselected)
 * @param {(id: string|null) => void} [opts.onChange]
 * @returns {HTMLElement}
 */
export function avatarPicker({ value = null, onChange = () => {} } = {}) {
  let selected = normalizeAvatar(value);
  const options = new Map();
  const grid = el('div', {
    class: 'avatar-grid',
    role: 'radiogroup',
    'aria-label': 'Elige tu ícono',
  });

  const paint = () => {
    for (const [id, btn] of options) {
      const on = id === selected;
      btn.setAttribute('aria-checked', String(on));
      btn.classList.toggle('selected', on);
      // Roving tabindex: the group is one stop; arrows move inside it.
      btn.tabIndex = on || (!selected && id === AVATAR_IDS[0]) ? 0 : -1;
    }
  };

  const pick = (id, focus = false) => {
    selected = normalizeAvatar(id);
    paint();
    if (focus && selected) options.get(selected)?.focus();
    onChange(selected);
  };

  for (const id of AVATAR_IDS) {
    const btn = el(
      'button',
      {
        type: 'button',
        class: 'avatar-opt',
        role: 'radio',
        'data-avatar': id,
        'aria-label': AVATAR_LABELS[id],
        onclick: () => pick(id),
      },
      icons.avatar(id),
      icons.check('ic avatar-opt__tick'),
    );
    options.set(id, btn);
    grid.append(btn);
  }

  // Arrow keys behave like a native radio group: move AND select.
  grid.addEventListener('keydown', (e) => {
    const focused = e.target?.dataset?.avatar;
    const current = AVATAR_IDS.indexOf(selected ?? focused ?? '');
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      next = (Math.max(current, 0) + 1) % AVATAR_IDS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      next = current <= 0 ? AVATAR_IDS.length - 1 : current - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = AVATAR_IDS.length - 1;
    }
    if (next === null) return;
    e.preventDefault();
    pick(AVATAR_IDS[next], true);
  });

  paint();
  return grid;
}

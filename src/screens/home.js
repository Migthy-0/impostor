import { registerScreen, go, el } from '../ui.js';
import { state } from '../state.js';
import { icons } from '../icons.js';

registerScreen('home', () => {
  const hostBtn = el(
    'button',
    { class: 'btn primary', onclick: () => go('name', { mode: 'host' }) },
    icons.crown(),
    el('span', {}, 'Crear sala'),
  );
  const joinBtn = el(
    'button',
    { class: 'btn', onclick: () => go('name', { mode: 'join' }) },
    icons.userPlus(),
    el('span', {}, 'Unirme'),
  );

  return el(
    'main',
    { class: 'screen home' },
    el('div', { class: 'logo-wrap' },
      el('h1', { class: 'logo' }, 'IMPOSTOR'),
      icons.secret('ic logo-mask'),
    ),
    el('p', { class: 'tagline' }, 'Uno no tiene la palabra. Descúbrelo.'),
    el('div', { class: 'actions' }, hostBtn, joinBtn),
    el('p', { class: 'footnote' },
      icons.users('ic-inline'),
      ' Juega de 3 a 10 con un celular cada uno',
    ),
  );
});

import { registerScreen, go, el, topbar } from '../ui.js';
import { icons } from '../icons.js';
import { state } from '../state.js';

registerScreen('home', () => {
  // One-shot message (e.g. the host left): show it once, then clear it.
  const notice = state.notice;
  state.notice = null;
  const isSubasta = state.game === 'subasta';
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
    topbar(() => { window.location.href = '/'; }, 'Volver'),
    el(
      'div',
      { class: 'logo-wrap' },
      el('h1', { class: 'logo' }, isSubasta ? 'SUBASTA' : 'IMPOSTOR'),
      isSubasta ? icons.gavel('ic logo-mask') : icons.secret('ic logo-mask'),
    ),
    el(
      'p',
      { class: 'tagline' },
      isSubasta ? 'Grita tu oferta. El último pone el precio.' : 'Todos saben la palabra. Menos uno.',
    ),
    notice && el('p', { class: 'hint status-line', role: 'status' }, notice),
    el('div', { class: 'actions' }, hostBtn, joinBtn),
    el(
      'p',
      { class: 'footnote' },
      icons.users('ic-inline'),
      isSubasta ? ' $20 y 4 lugares por jugador. Ofrece por los mejores' : ' Juega de 3 a 10 con un celular cada uno',
    ),
  );
});

import { registerScreen, go, el } from '../ui.js';
import { state } from '../state.js';

registerScreen('home', () => {
  const hostBtn = el('button', { class: 'btn primary', onclick: () => go('name', { mode: 'host' }) }, 'Crear sala');
  const joinBtn = el('button', { class: 'btn', onclick: () => go('name', { mode: 'join' }) }, 'Unirme');

  return el(
    'main',
    { class: 'screen home' },
    el('h1', { class: 'logo' }, 'IMPOSTOR'),
    el('p', { class: 'tagline' }, 'Uno no tiene la palabra. Descúbrelo.'),
    el('div', { class: 'actions' }, hostBtn, joinBtn),
  );
});

import { registerScreen, go, el, topbar, navigateTo } from '../ui.js';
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

  // Subasta draws a gavel on a podium; Impostor keeps its mask under the same spotlight.
  const art = isSubasta
    ? svgFrom(GAVEL_ART, 'home-art')
    : icons.secret('ic home-mask');
  const rules = isSubasta
    ? el(
        'p',
        { class: 'footnote home-rules', 'aria-label': '$20 y 4 lugares por jugador' },
        el('span', { class: 'rules-chip' }, '$20'),
        el('span', { class: 'rules-slots', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'), el('i')),
        el('span', {}, '$20 y 4 lugares por jugador'),
      )
    : el('p', { class: 'footnote' }, icons.users('ic-inline'), ' Juega de 3 a 10 con un celular cada uno');

  return el(
    'main',
    { class: 'screen home' },
    el('div', { class: 'home-beam', 'aria-hidden': 'true' }),
    topbar(() => { navigateTo('/'); }, 'Volver'),
    el(
      'div',
      { class: 'home-stage' },
      el('div', { class: 'home-art-wrap' }, isSubasta ? el('div', { class: 'home-podium', 'aria-hidden': 'true' }) : null, art),
      el('h1', { class: 'logo' }, isSubasta ? 'SUBASTA' : 'IMPOSTOR'),
      isSubasta
        ? el('p', { class: 'tagline' }, 'Cómprate lo mejor… ', el('b', {}, 'o quédate con lo que nadie quiso.'))
        : el('p', { class: 'tagline' }, 'Todos saben la palabra. Menos uno.'),
      notice && el('p', { class: 'hint status-line', role: 'status' }, notice),
    ),
    el('section', { class: 'home-dock', 'aria-label': 'Acciones' }, rules, el('div', { class: 'actions' }, hostBtn, joinBtn)),
  );
});

/** Build an SVG element from a trusted inline string (our own artwork). */
function svgFrom(markup, cls) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  const node = t.content.firstElementChild;
  node.setAttribute('class', cls);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

const GAVEL_ART = `<svg viewBox="0 0 300 300">
  <ellipse cx="150" cy="262" rx="104" ry="14" fill="#0d0b1e" opacity=".6"/>
  <rect x="88" y="236" width="124" height="22" rx="10" fill="#a855f7"/>
  <rect x="88" y="236" width="124" height="8" rx="4" fill="#d8b4fe" opacity=".55"/>
  <g class="gavel-hammer">
    <g transform="rotate(38 150 150)" stroke="#0d0b1e" stroke-width="3">
      <rect x="140" y="140" width="20" height="130" rx="8" fill="#2a2358" stroke="#d8b4fe"/>
      <rect x="82" y="62" width="136" height="64" rx="16" fill="#ff4d6d" stroke="#c9184a"/>
      <rect x="98" y="62" width="14" height="64" fill="#e879f9" stroke="none"/>
      <rect x="188" y="62" width="14" height="64" fill="#e879f9" stroke="none"/>
    </g>
  </g>
</svg>`;

// The viewport measurements install themselves when this module loads in a
// browser: the game pages get them through here.
import './viewport.js';
import { navigate } from 'astro:transitions/client';
import { icons } from './icons.js';
import { mountMusicButton } from './music.js';
import { mountVersionBadge } from './app-version.js';
import { stopRoomHeartbeat, stopHostWatch } from './state.js';

// Every game screen (Impostor, Subasta, local/demo and end screens) shares the
// page shell: the version badge lives on <body> and survives screen swaps.
mountVersionBadge();
// ClientRouter swaps the whole body: the badge belongs to the new body too.
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('astro:page-load', () => mountVersionBadge());
}

/** Navigate through Astro's ClientRouter, so leaving a game never reloads the app. */
export function navigateTo(href) {
  return navigate(href);
}

/** Minimal screen router: each screen is a function returning DOM content. */
const screens = new Map();

export function registerScreen(name, render) {
  screens.set(name, render);
}

export function go(name, params = {}) {
  const render = screens.get(name);
  if (!render) throw new Error(`Unknown screen: ${name}`);
  // Any navigation ends the previous screen's host heartbeat; screens that
  // still need one start their own after mounting.
  stopRoomHeartbeat();
  stopHostWatch();
  const root = document.querySelector('#app');
  if (!root) throw new Error('Missing #app');
  root.replaceChildren(render(params));
  window.scrollTo(0, 0);
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (typeof v === 'boolean') {
      // Boolean attributes (disabled, hidden, checked…): false must NOT set
      // the attribute at all — a present "disabled=false" still disables.
      if (v) node.setAttribute(k, '');
    }
    else node.setAttribute(
      {
        for: 'htmlFor',
      }[k] ?? k,
      v,
    );
  }
  for (const child of children.flat()) {
    // null/undefined/false mean "nothing here": appending them would print
    // the literal text "null" on screen.
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/**
 * Round speaker toggle for the background music. The two icons are both in the
 * DOM and CSS shows the one that matches aria-pressed, so the state is painted
 * without a re-render.
 */
export function musicButton(extraClass = '') {
  const button = el(
    'button',
    {
      class: `music-btn${extraClass ? ` ${extraClass}` : ''}`,
      type: 'button',
      'aria-label': 'Música',
    },
    el('span', { class: 'music-btn__ic music-btn__on' }, icons.volumeOn('ic')),
    el('span', { class: 'music-btn__ic music-btn__off' }, icons.volumeOff('ic')),
  );
  return mountMusicButton(button);
}

/** Fixed top bar with a back affordance and the music toggle; spawned once per screen. */
export function topbar(backTo, label = 'Volver', icon = icons.leave) {
  return el(
    'nav',
    { class: 'topbar' },
    el(
      'button',
      { class: 'btn ghost back', onclick: backTo },
      icon('ic'),
      el('span', {}, label),
    ),
    musicButton(),
  );
}

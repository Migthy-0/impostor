export const app = document.querySelector('#app');

import { icons } from './icons.js';
import { stopRoomHeartbeat, stopHostWatch } from './state.js';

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
  app.replaceChildren(render(params));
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

/** Fixed top bar with a back affordance; screens spawn it once. */
export function topbar(backTo, label = 'Volver') {
  return el(
    'nav',
    { class: 'topbar' },
    el(
      'button',
      { class: 'btn ghost back', onclick: backTo },
      icons.leave(),
      el('span', {}, label),
    ),
  );
}

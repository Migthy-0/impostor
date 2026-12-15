import '../../shared/lifecycle.js';
import { mountVersionBadge } from '../../shared/app-version.js';
import { mountBasta } from './screen.js';

const GAME = 'basta';
let startedRoot = null;
let controller = null;

/** Start the Basta page: called on first load and on every ClientRouter arrival. */
export function start() {
  const root = document.querySelector(`#app[data-game="${GAME}"]`);
  if (!root || root === startedRoot) return;
  startedRoot = root;
  mountVersionBadge();
  controller?.stop?.();
  const demo = new URLSearchParams(window.location.search).has('demo');
  controller = mountBasta(root, { demo });
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('astro:page-load', () => { start(); });
}

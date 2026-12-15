/**
 * Generating overlay: blocks the page while the Subasta catalog is built.
 * Three sealed lot tickets are dealt over the neon stage; pure CSS, respects
 * prefers-reduced-motion (static tickets, no travel). Shared with the lobby,
 * which shows it to joiners while the catalog is on its way.
 */

import { el } from '../ui.js';
import { helpIcon } from '../../games/subasta/config-icons.js';

export function generatingOverlay(text = 'Creando el catálogo…') {
  const lot = () =>
    el(
      'div',
      { class: 'gen-ticket' },
      el('span', { class: 'gen-q' }, helpIcon('ic')),
      el('span', { class: 'gen-blur' }),
    );

  return el(
    'div',
    { class: 'gen-overlay gen-overlay--catalog', role: 'status', 'aria-live': 'polite' },
    el(
      'div',
      { class: 'gen-frame' },
      el('span', { class: 't-band', 'aria-hidden': 'true' }),
      el('span', { class: 'kicker' }, 'Subasta · Catálogo'),
      el('h2', { class: 'gen-title' }, 'Creando el catálogo'),
      el(
        'div',
        { class: 'gen-stage', 'aria-hidden': 'true' },
        el('div', { class: 'gen-deck' }, lot(), lot(), lot()),
        el('div', { class: 'gen-ground' }),
      ),
      el('p', { class: 'gen-text' }, text),
      el(
        'p',
        { class: 'gen-sub' },
        'Armar el catálogo puede tardar hasta un minuto. ',
        el('strong', {}, 'No cierres la pantalla.'),
      ),
    ),
  );
}

/**
 * Generating overlay: blocks the page while the AI builds the catalog.
 * A golden ball drops, bounces and pops into a gavel. Pure CSS, respects
 * prefers-reduced-motion (static gavel, no travel).
 */

import { el } from '../ui.js';

export function generatingOverlay(text = 'Creando el catálogo…') {
  return el(
    'div',
    { class: 'gen-overlay', role: 'status', 'aria-live': 'polite' },
    el(
      'div',
      { class: 'gen-stage' },
      el('div', { class: 'gen-ball', 'aria-hidden': 'true' }),
      el('div', {
        class: 'gen-icon',
        'aria-hidden': 'true',
        // Lucide gavel, inline (no emoji, no external assets).
        innerHTML:
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 12.5-8 8a2.12 2.12 0 1 1-3-3l8-8"/><path d="M16 16 6 6"/><path d="m8 8 6-6"/><path d="m9 7 8 8"/><path d="m21 11-8-8"/></svg>',
      }),
      el('div', { class: 'gen-ground', 'aria-hidden': 'true' }),
      el('p', { class: 'gen-text' }, text),
    ),
  );
}

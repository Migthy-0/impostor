// Lucide icons that live only on the Impostor config screen (difficulty faces).
// Imported raw via Vite ?raw, same pattern as src/shared/icons.js.
import smile from 'lucide-static/icons/smile.svg?raw';
import meh from 'lucide-static/icons/meh.svg?raw';
import frown from 'lucide-static/icons/frown.svg?raw';

const DIFF_SVGS = { easy: smile, medium: meh, hard: frown };

export function diffIcon(level, cls = 'ic-inline') {
  const svg = DIFF_SVGS[level];
  if (!svg) return null;
  const tpl = document.createElement('template');
  tpl.innerHTML = svg.trim();
  const node = tpl.content.firstElementChild;
  if (node) {
    for (const token of cls.split(/\s+/)) {
      if (token) node.classList.add(token);
    }
    node.setAttribute('aria-hidden', 'true');
    node.setAttribute('focusable', 'false');
  }
  return node;
}

// Lucide icons that live only on the Subasta config/catalog surfaces (sealed
// lot question mark). Imported raw via Vite ?raw, same pattern as
// src/shared/icons.js.
import circleHelp from 'lucide-static/icons/circle-help.svg?raw';

export function helpIcon(cls = 'ic') {
  const tpl = document.createElement('template');
  tpl.innerHTML = circleHelp.trim();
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

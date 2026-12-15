// Lucide icons the Subasta in-game screen needs beyond src/shared/icons.js
// (undo, close, chevron and play). Same raw-SVG pattern as the shared module.
import undo2 from 'lucide-static/icons/undo-2.svg?raw';
import x from 'lucide-static/icons/x.svg?raw';
import chevronDown from 'lucide-static/icons/chevron-down.svg?raw';
import play from 'lucide-static/icons/play.svg?raw';

const icon = (svg, cls = 'ic') => {
  if (!cls) return null;
  const tpl = document.createElement('template');
  tpl.innerHTML = svg.trim();
  const node = tpl.content.firstElementChild;
  if (node) {
    for (const token of cls.split(/\s+/)) {
      if (token) node.classList.add(token);
    }
    node.setAttribute('aria-hidden', 'true');
  }
  return node;
};

export const gameIcons = {
  undo: (c) => icon(undo2, c),
  close: (c) => icon(x, c),
  chevronDown: (c) => icon(chevronDown, c),
  play: (c) => icon(play, c),
};

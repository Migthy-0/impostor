// Lucide icons (ISC license) imported as raw SVG via Vite ?raw — no emoji.
import crown from 'lucide-static/icons/crown.svg?raw';
import userPlus from 'lucide-static/icons/user-plus.svg?raw';
import users from 'lucide-static/icons/users.svg?raw';
import lock from 'lucide-static/icons/lock.svg?raw';
import copy from 'lucide-static/icons/copy.svg?raw';
import check from 'lucide-static/icons/check.svg?raw';
import eye from 'lucide-static/icons/eye.svg?raw';
import eyeOff from 'lucide-static/icons/eye-off.svg?raw';
import vote from 'lucide-static/icons/vote.svg?raw';
import trophy from 'lucide-static/icons/trophy.svg?raw';
import refreshCcw from 'lucide-static/icons/refresh-ccw.svg?raw';
import info from 'lucide-static/icons/info.svg?raw';
import timer from 'lucide-static/icons/timer.svg?raw';
import minus from 'lucide-static/icons/minus.svg?raw';
import plus from 'lucide-static/icons/plus.svg?raw';
import pawPrint from 'lucide-static/icons/paw-print.svg?raw';
import utensils from 'lucide-static/icons/utensils.svg?raw';
import mapPin from 'lucide-static/icons/map-pin.svg?raw';
import volleyball from 'lucide-static/icons/volleyball.svg?raw';
import globe from 'lucide-static/icons/globe.svg?raw';
import secret from 'lucide-static/icons/venetian-mask.svg?raw';
import categoryTags from 'lucide-static/icons/tags.svg?raw';
import megaphone from 'lucide-static/icons/megaphone.svg?raw';
import logOut from 'lucide-static/icons/log-out.svg?raw';
import alertTriangle from 'lucide-static/icons/triangle-alert.svg?raw';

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

export const icons = {
  crown: (c) => icon(crown, c),
  userPlus: (c) => icon(userPlus, c),
  users: (c) => icon(users, c),
  lock: (c) => icon(lock, c),
  copy: (c) => icon(copy, c),
  check: (c) => icon(check, c),
  eye: (c) => icon(eye, c),
  eyeOff: (c) => icon(eyeOff, c),
  vote: (c) => icon(vote, c),
  trophy: (c) => icon(trophy, c),
  refresh: (c) => icon(refreshCcw, c),
  info: (c) => icon(info, c),
  timer: (c) => icon(timer, c),
  minus: (c) => icon(minus, c),
  plus: (c) => icon(plus, c),
  paw: (c) => icon(pawPrint, c),
  utensils: (c) => icon(utensils, c),
  mapPin: (c) => icon(mapPin, c),
  volleyball: (c) => icon(volleyball, c),
  globe: (c) => icon(globe, c),
  secret: (c) => icon(secret, c),
  tags: (c) => icon(categoryTags, c),
  megaphone: (c) => icon(megaphone, c),
  leave: (c) => icon(logOut, c),
  alert: (c) => icon(alertTriangle, c),
};

export const CATEGORY_ICONS = {
  animales: 'paw',
  comida: 'utensils',
  lugares: 'mapPin',
  deportes: 'volleyball',
};

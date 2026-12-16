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
import cards from 'lucide-static/icons/layers.svg?raw';
import categoryTags from 'lucide-static/icons/tags.svg?raw';
import sparkles from 'lucide-static/icons/sparkles.svg?raw';
import film from 'lucide-static/icons/film.svg?raw';
import waves from 'lucide-static/icons/waves.svg?raw';
import flame from 'lucide-static/icons/flame.svg?raw';
import zap from 'lucide-static/icons/zap.svg?raw';
import ghost from 'lucide-static/icons/ghost.svg?raw';
import drama from 'lucide-static/icons/drama.svg?raw';
import megaphone from 'lucide-static/icons/megaphone.svg?raw';
import logOut from 'lucide-static/icons/log-out.svg?raw';
import alertTriangle from 'lucide-static/icons/triangle-alert.svg?raw';
import pencil from 'lucide-static/icons/pencil.svg?raw';
import gavel from 'lucide-static/icons/gavel.svg?raw';
// Salas cartelera: create arrow, ticket stub, loading spinner.
import arrowRight from 'lucide-static/icons/arrow-right.svg?raw';
import arrowLeft from 'lucide-static/icons/arrow-left.svg?raw';
import ticket from 'lucide-static/icons/ticket.svg?raw';
import loader from 'lucide-static/icons/loader.svg?raw';
// Music on/off toggle (topbar speaker button).
import volume2 from 'lucide-static/icons/volume-2.svg?raw';
import volumeX from 'lucide-static/icons/volume-x.svg?raw';
// Player avatar gallery (src/shared/avatars.js names them): playful, neon-friendly.
import cat from 'lucide-static/icons/cat.svg?raw';
import dog from 'lucide-static/icons/dog.svg?raw';
import rabbit from 'lucide-static/icons/rabbit.svg?raw';
import skull from 'lucide-static/icons/skull.svg?raw';
import star from 'lucide-static/icons/star.svg?raw';
import heart from 'lucide-static/icons/heart.svg?raw';
import rocket from 'lucide-static/icons/rocket.svg?raw';
import gamepad2 from 'lucide-static/icons/gamepad-2.svg?raw';
import music from 'lucide-static/icons/music.svg?raw';
import pizza from 'lucide-static/icons/pizza.svg?raw';
import cherry from 'lucide-static/icons/cherry.svg?raw';
import moon from 'lucide-static/icons/moon.svg?raw';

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

// Gallery id → raw SVG. The ids are the lucide file names on purpose: the
// gallery in src/shared/avatars.js, this map and the SQL check constraint on
// players.avatar must name the same icons.
export const AVATAR_SVGS = {
  cat,
  dog,
  rabbit,
  ghost,
  skull,
  crown,
  flame,
  star,
  heart,
  rocket,
  'gamepad-2': gamepad2,
  music,
  pizza,
  cherry,
  zap,
  moon,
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
  cards: (c) => icon(cards, c),
  tags: (c) => icon(categoryTags, c),
  sparkles: (c) => icon(sparkles, c),
  film: (c) => icon(film, c),
  waves: (c) => icon(waves, c),
  flame: (c) => icon(flame, c),
  zap: (c) => icon(zap, c),
  ghost: (c) => icon(ghost, c),
  drama: (c) => icon(drama, c),
  megaphone: (c) => icon(megaphone, c),
  leave: (c) => icon(logOut, c),
  alert: (c) => icon(alertTriangle, c),
  edit: (c) => icon(pencil, c),
  gavel: (c) => icon(gavel, c),
  arrowRight: (c) => icon(arrowRight, c),
  arrowLeft: (c) => icon(arrowLeft, c),
  ticket: (c) => icon(ticket, c),
  loader: (c) => icon(loader, c),
  volumeOn: (c) => icon(volume2, c),
  volumeOff: (c) => icon(volumeX, c),
  /** One gallery avatar by id; unknown ids render nothing (the caller falls back). */
  avatar: (id, c = 'avatar-ic') =>
    Object.hasOwn(AVATAR_SVGS, id) ? icon(AVATAR_SVGS[id], c) : null,
};

export const CATEGORY_ICONS = {
  animales: 'paw',
  comida: 'utensils',
  lugares: 'mapPin',
  deportes: 'volleyball',
  // Franchise packs (generated by scripts/sync-character-packs.mjs)
  disney: 'sparkles',
  pixar: 'film',
  bobesponja: 'waves',
  dragonball: 'flame',
};

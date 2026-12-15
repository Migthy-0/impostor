// The player icon gallery: a handful of neon icons chosen once on the name
// screen. Nothing is uploaded and nobody registers — the pick travels in the
// player's room row and dies with the room.
//
// This module is deliberately DOM-free and free of `?raw` imports so the
// gallery, its validator and the badge fallback can be unit-tested in plain
// node: screens pass their own `el`/`icons` helpers in.
import { colorFor } from './avatar.js';

/** Hero icon ids; they are also the lucide file names imported by src/shared/icons.js
 *  and the values allowed by the `players.avatar` check constraint. */
export const AVATAR_IDS = [
  'cat',
  'dog',
  'rabbit',
  'ghost',
  'skull',
  'crown',
  'flame',
  'star',
  'heart',
  'rocket',
  'gamepad-2',
  'music',
  'pizza',
  'cherry',
  'zap',
  'moon',
];

/** Spoken names for the picker (screen readers only; the grid is icons). */
export const AVATAR_LABELS = {
  cat: 'Gato',
  dog: 'Perro',
  rabbit: 'Conejo',
  ghost: 'Fantasma',
  skull: 'Calavera',
  crown: 'Corona',
  flame: 'Llama',
  star: 'Estrella',
  heart: 'Corazón',
  rocket: 'Cohete',
  'gamepad-2': 'Mando',
  music: 'Música',
  pizza: 'Pizza',
  cherry: 'Cereza',
  zap: 'Rayo',
  moon: 'Luna',
};

/** True only for a string that is exactly one of the gallery ids. */
export function isAvatarId(value) {
  return typeof value === 'string' && AVATAR_IDS.includes(value);
}

/**
 * Anything that is not a gallery id (missing column on old rooms, junk from a
 * tampered client) becomes null, which means "keep the classic colored dot".
 */
export function normalizeAvatar(value) {
  return isAvatarId(value) ? value : null;
}

/**
 * The small badge that goes before a player's name: their chosen icon, or the
 * classic colored dot for players who never picked one (rooms created before
 * the gallery) or whose stored id is unknown.
 *
 * @param {{id?: string, name?: string, avatar?: string|null}} player
 * @param {{el: Function, icons: object}} deps screen helpers (kept injected so
 *   this module never touches the DOM itself)
 * @returns {HTMLElement} span.player-avatar (icon) or span.player-dot (fallback)
 */
export function avatarBadge(player, { el, icons }) {
  const id = normalizeAvatar(player?.avatar);
  const svg = id ? icons?.avatar?.(id) : null;
  if (svg) {
    return el('span', { class: 'player-avatar', 'aria-hidden': 'true' }, svg);
  }
  return el('span', {
    class: 'player-dot',
    'aria-hidden': 'true',
    style: `background:${colorFor(player?.id)}`,
  });
}

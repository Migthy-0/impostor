// What this device remembers between rooms: the player's name and the icon
// they picked. Both outlive any room (a new room, a refresh) without any
// account. The room session is wiped on leave; these keys are deliberately
// separate.
import { normalizeAvatar, AVATAR_IDS } from './avatars.js';
import { isCardLike } from './text-privacy.js';

const NAME_KEY = 'impostor:name';
const AVATAR_KEY = 'impostor:avatar';
const MAX_NAME = 16;

const defaultStorage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

export function loadName(storage = defaultStorage()) {
  try {
    const raw = String(storage?.getItem(NAME_KEY) ?? '');
    if (isCardLike(raw)) return '';
    const clean = raw.slice(0, MAX_NAME);
    return isCardLike(clean) ? '' : clean;
  } catch {
    return '';
  }
}

export function saveName(name, storage = defaultStorage()) {
  const raw = String(name ?? '');
  const clean = raw.trim().slice(0, MAX_NAME).trim();
  if (!clean) return;
  if (isCardLike(raw) || isCardLike(clean)) return;
  try {
    storage?.setItem(NAME_KEY, clean);
  } catch {
    // Private mode or full storage: the game works, it just asks again later.
  }
}

/** The icon picked last time, or null when there is none / it is not ours. */
export function loadAvatar(storage = defaultStorage()) {
  try {
    return normalizeAvatar(storage?.getItem(AVATAR_KEY));
  } catch {
    return null;
  }
}

/**
 * Remember the picked icon. Anything outside the gallery is ignored instead of
 * stored: the key never holds an id the rooms would refuse.
 */
export function saveAvatar(avatar, storage = defaultStorage()) {
  const clean = normalizeAvatar(avatar);
  if (!clean) return;
  try {
    storage?.setItem(AVATAR_KEY, clean);
  } catch {
    // Same as the name: a blocked storage just asks again next time.
  }
}

/**
 * The device's saved profile for one-tap joining. A saved name is enough: the
 * icon is optional and falls back to the first gallery icon, so a player who
 * skipped it is never asked again.
 */
export function savedIdentity(storage = defaultStorage()) {
  const name = loadName(storage);
  if (!name) return null;
  return { name, avatar: loadAvatar(storage) ?? AVATAR_IDS[0] };
}

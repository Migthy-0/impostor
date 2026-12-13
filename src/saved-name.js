// What this device remembers between rooms: the player's name and the icon
// they picked. Both outlive any room (a new room, a refresh) without any
// account. The room session is wiped on leave; these keys are deliberately
// separate.
import { normalizeAvatar } from './avatars.js';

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
    return (storage?.getItem(NAME_KEY) ?? '').slice(0, MAX_NAME);
  } catch {
    return '';
  }
}

export function saveName(name, storage = defaultStorage()) {
  const clean = String(name ?? '').trim().slice(0, MAX_NAME).trim();
  if (!clean) return;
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

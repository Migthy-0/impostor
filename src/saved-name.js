// The player's name outlives any room: it is kept on this device so a new room
// (or a refresh) does not ask for it again. The room session is wiped on leave;
// this key is deliberately separate.
const NAME_KEY = 'impostor:name';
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

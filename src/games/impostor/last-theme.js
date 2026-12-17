// The host's last used theme, remembered on this device. Same storage pattern
// as the player's name/avatar (src/shared/saved-name.js): the value outlives
// any room so the next room can default to the theme this host actually plays.
import { MAX_PROMPT, promptValid } from './config-rules.js';
import { isCardLike } from '../../shared/text-privacy.js';

const THEME_KEY = 'impostor:last-theme';

const defaultStorage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

/** The last theme this device played, or null when there is none / it is invalid. */
export function loadLastTheme(storage = defaultStorage()) {
  try {
    const stored = String(storage?.getItem(THEME_KEY) ?? '').trim();
    if (isCardLike(stored)) return null;
    const raw = stored.slice(0, MAX_PROMPT).trim();
    return promptValid(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** Remember the theme that was saved or played. Invalid themes are ignored. */
export function saveLastTheme(theme, storage = defaultStorage()) {
  const trimmed = typeof theme === 'string' ? theme.trim() : '';
  if (isCardLike(trimmed)) return;
  const clean = trimmed.slice(0, MAX_PROMPT).trim();
  if (!promptValid(clean)) return;
  try {
    storage?.setItem(THEME_KEY, clean);
  } catch {
    // Private mode or full storage: the default config still works.
  }
}

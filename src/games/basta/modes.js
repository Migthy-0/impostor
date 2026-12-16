/**
 * Basta — game-mode config, category sample draw and safe persistence.
 * Pure helpers (no DOM, no network, no AI): the mode screen and the unit
 * tests drive the same code.
 */
import { ALL, ROUND_CATEGORY_COUNT, drawCategories } from './categories.js';

/** localStorage key for the last chosen mode. */
export const MODE_STORAGE_KEY = 'basta-mode';

/** First visit (or unreadable storage) starts on Basta tradicional. */
export const DEFAULT_MODE = 'trad';

export const MODES = Object.freeze({
  trad: Object.freeze({
    id: 'trad',
    name: 'Basta tradicional',
    line: 'Las 6 de siempre',
    hint: 'Listo: Basta tradicional',
    pill: '6 fijas',
  }),
  revoltijo: Object.freeze({
    id: 'revoltijo',
    name: 'Revoltijo',
    line: '10 categorías al azar de más de 600',
    hint: 'Listo: Revoltijo',
    pill: 'Al azar',
  }),
});

export const MODE_LIST = Object.freeze([MODES.trad, MODES.revoltijo]);

/** The six fixed categories are the first six of the pool, in order. */
export const FIXED_CATEGORIES = Object.freeze(ALL.slice(0, 6));

export function isMode(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(MODES, value);
}

/** Return the valid storage value, or null when absent, invalid or blocked. */
export function storedMode(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return null;
    const raw = storage.getItem(MODE_STORAGE_KEY);
    return isMode(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** Restore the last chosen mode; falls back to Tradicional safely. */
export function loadMode(storage) {
  return storedMode(storage) ?? DEFAULT_MODE;
}

/** Persist the chosen mode; never throws when storage is missing or blocked. */
export function saveMode(mode, storage) {
  try {
    if (!isMode(mode) || !storage || typeof storage.setItem !== 'function') return false;
    storage.setItem(MODE_STORAGE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}

/**
 * Draw the category sample the player sees and will play: the fixed six for
 * Tradicional, or ROUND_CATEGORY_COUNT distinct categories from the pool for
 * Revoltijo. `rng` is injectable for deterministic tests.
 */
export function drawSample(mode, rng = Math.random) {
  if (mode === 'revoltijo') return drawCategories(ROUND_CATEGORY_COUNT, rng);
  return FIXED_CATEGORIES;
}

/**
 * Basta — pure round rules. No DOM, no network, no timers: the local slice
 * (src/games/basta/screen.js) and the unit tests drive the same functions.
 */
import { ALL, ROUND_CATEGORY_COUNT, drawCategories } from './categories.js';

export { ROUND_CATEGORY_COUNT, drawCategories };

/**
 * The six classic categories, kept in their original order and words as the
 * documented classic set (and default list for direct helper calls). A real
 * round draws ROUND_CATEGORY_COUNT random categories from categories.js.
 */
export const CATEGORIES = Object.freeze(ALL.slice(0, 6));

/**
 * Round letters: the Spanish alphabet minus the hard initials.
 * Excluded: K, W, X, Y (rare or foreign in everyday Spanish words), Ñ
 * (a letter of its own with very few common nouns), Q (always followed by a
 * silent u and few common nouns) and Z (few common nouns, collides with C/S).
 */
export const LETTERS = Object.freeze('ABCDEFGHIJLMNOPRSTUV'.split(''));

/** A player shouts BASTA: the others get ten seconds to finish (S4). */
export const BANNER_SECONDS = 10;
export const BANNER_MESSAGE = '¡Alguien gritó BASTA! Te quedan 10 s';

/**
 * Pick a round letter from LETTERS. `rng` is injectable for deterministic
 * tests; it is called exactly once and its result is clamped to [0, 1].
 */
export function pickLetter(rng = Math.random) {
  const raw = typeof rng === 'function' ? Number(rng()) : 0;
  const value = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
  const index = Math.min(LETTERS.length - 1, Math.floor(value * LETTERS.length));
  return LETTERS[index];
}

/**
 * Accent-insensitive fold. Ñ is protected before stripping combining marks so
 * it stays Ñ (a separate Spanish letter) instead of becoming N.
 */
function fold(value) {
  return String(value)
    .normalize('NFC')
    .toLowerCase()
    .replace(/ñ/g, '\u0000')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0000/g, 'ñ');
}

/**
 * True when the answer starts with the round letter, ignoring leading and
 * trailing spaces, case and accents ("  Álvaro" starts with "A").
 */
export function startsWithLetter(answer, letter) {
  if (typeof answer !== 'string' || typeof letter !== 'string') return false;
  const needle = fold(letter.trim());
  const haystack = fold(answer.trim());
  if (!needle || !haystack) return false;
  return haystack.startsWith(needle);
}

/**
 * Validate every category of the round for the round letter. Accepts an
 * object keyed by category key (what the screen uses) or an array in the same
 * order as `categories`. Returns { [key]: { ok, empty, wrongLetter } } for
 * every category in the list.
 */
export function validateAnswers(answers, letter, categories = CATEGORIES) {
  const report = {};
  const list = Array.isArray(categories) ? categories : [];
  list.forEach((category, index) => {
    const raw = Array.isArray(answers) ? answers[index] : answers?.[category.key];
    const text = raw === null || raw === undefined ? '' : String(raw).trim();
    const empty = text.length === 0;
    const wrongLetter = !empty && !startsWithLetter(text, letter);
    report[category.key] = { ok: !empty && !wrongLetter, empty, wrongLetter };
  });
  return report;
}

/** BASTA is allowed only when all round categories are filled and valid. */
export function canCallBasta(answers, letter, categories = CATEGORIES) {
  const list = Array.isArray(categories) ? categories : [];
  if (list.length === 0) return false;
  const report = validateAnswers(answers, letter, list);
  return list.every((category) => report[category.key].ok);
}

/**
 * Seconds left in the 10 s warning window, rounded up so the clock shows 10
 * for the whole first second and 0 once the window is over.
 */
export function bannerRemaining(startedAt, now, totalSeconds = BANNER_SECONDS) {
  const total = Number.isFinite(totalSeconds) && totalSeconds > 0 ? totalSeconds : BANNER_SECONDS;
  if (!Number.isFinite(startedAt) || !Number.isFinite(now)) return 0;
  const elapsed = now - startedAt;
  if (elapsed <= 0) return total;
  const remaining = Math.ceil((total * 1000 - elapsed) / 1000);
  if (remaining <= 0) return 0;
  return Math.min(total, remaining);
}

/** m:ss label for the topbar clock (e.g. 42 -> "0:42", 65 -> "1:05"). */
export function formatClock(seconds) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

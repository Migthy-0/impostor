// Pure rules for the Impostor configuration screen (design/estilo-cartelera/03-config-impostor.html).
// No DOM, no Supabase: node --test exercises the real validation and payload rules.

export const MIN_PROMPT = 3;
export const MAX_PROMPT = 40;
export const MIN_PLAYERS = 3;

/** Quick theme chips shared by the config screen and the room default config. */
export const QUICK_THEMES = [
  'Personajes de Dragon Ball',
  'Animales',
  'Comida mexicana',
  'Superhéroes',
  'Películas de Disney',
];

/** A prompt is valid with at least 3 non-space letters. */
export function promptValid(value) {
  return typeof value === 'string' && value.trim().length >= MIN_PROMPT;
}

/** Server rule: reject when impostors * 2 >= players. */
export function maxImpostors(players) {
  const n = Number(players) || 0;
  return Math.max(1, Math.floor((n - 1) / 2));
}

/** The warning only exists once a room has enough players to deal a round. */
export function tooManyImpostors(players, impostors) {
  const n = Number(players) || 0;
  const k = Number(impostors) || 0;
  return n > 2 && k * 2 >= n;
}

export function impostorWarning(players, impostors) {
  if (!tooManyImpostors(players, impostors)) return '';
  return `Con ${players} jugadores caben hasta ${maxImpostors(players)}`;
}

export function normalizeLevel(level) {
  return level === 'medium' || level === 'hard' ? level : 'easy';
}

export function levelLabel(level) {
  return { easy: 'Fácil', medium: 'Medio', hard: 'Difícil' }[normalizeLevel(level)];
}

/**
 * True when the saved room config is ready to deal a round: the theme was
 * saved with a valid prompt and the impostor count fits the current players.
 * Reuses the same two rules as the config screen (promptValid/tooManyImpostors).
 */
export function configReady(config, players = 0) {
  if (!promptValid(config?.custom_category)) return false;
  const impostors = Number.isInteger(config?.impostors) && config.impostors >= 1 ? config.impostors : 1;
  return !tooManyImpostors(players, impostors);
}

/**
 * Build the rooms.config payload for the single-prompt screen. The edge
 * function's existing custom-category path consumes category='custom',
 * custom_category (the topic prompt) and custom_level (difficulty).
 */
export function buildConfig({
  recentWords,
  prompt,
  level,
  impostors,
}) {
  const n = Math.max(1, Math.round(Number(impostors)) || 1);
  const category = typeof prompt === 'string' ? prompt.trim().slice(0, MAX_PROMPT) : '';
  return {
    ...(Array.isArray(recentWords) ? { recent_words: recentWords } : {}),
    category: 'custom',
    impostors: n,
    custom_category: category,
    custom_level: normalizeLevel(level),
  };
}

/**
 * The default config a fresh Impostor room starts with: the host's last used
 * theme when there is one, otherwise the first quick chip, plus the existing
 * defaults (easy difficulty, one impostor).
 */
export function buildDefaultConfig({ lastTheme, recentWords, game } = {}) {
  const prompt = promptValid(lastTheme)
    ? lastTheme.trim().slice(0, MAX_PROMPT)
    : QUICK_THEMES[0];
  return {
    ...(typeof game === 'string' && game ? { game } : {}),
    ...buildConfig({ recentWords, prompt, level: 'easy', impostors: 1 }),
  };
}

/**
 * start-round's raw errors mention the model by name. The product keeps that
 * invisible, so every failure maps to friendly Spanish without IA/AI wording.
 */
export function friendlyRoundError(raw) {
  const text = typeof raw === 'string' ? raw : '';
  if (/l[íi]mite/i.test(text)) return 'El generador de palabras está ocupado. Intenta de nuevo.';
  if (/configurada/i.test(text)) return 'El generador de palabras no está disponible.';
  if (/no respondi[óo]|contactar|suficientes/i.test(text)) {
    return 'No se pudo generar la palabra. Intenta de nuevo.';
  }
  return 'No se pudo repartir la partida. Intenta de nuevo.';
}

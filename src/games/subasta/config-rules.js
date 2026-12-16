// Pure rules for the Subasta configuration screen
// (design/estilo-cartelera/04-subasta-config.html). No DOM, no Supabase:
// node --test exercises validation, the catalog count and the friendly
// error mapping (the server prompt is out of scope here).

export const MIN_THEME = 3;
export const MAX_THEME = 60;
export const ERROR_COPY = 'Escribe un tema de al menos 3 letras.';
export const THEME_HELP = 'Un tema claro da mejores ítems.';
export const THEME_HELP_STRONG = 'Máx. 60 caracteres.';
export const THEME_HELP_ERROR = 'Escribe al menos 3 letras para armar el catálogo.';

/** Lot kinds the subasta-catalog edge function accepts (optional). */
export const LOT_KINDS = Object.freeze(['personajes', 'objetos', 'lugares', 'sagas']);

/** A theme is valid with at least 3 non-space letters. */
export function themeValid(value) {
  return typeof value === 'string' && value.trim().length >= MIN_THEME;
}

/** Canonical lot kind, or null when the value is not an allowed kind. */
export function normalizeKind(value) {
  if (typeof value !== 'string') return null;
  const kind = value.trim().toLowerCase();
  return LOT_KINDS.includes(kind) ? kind : null;
}

/** invoke body for subasta-catalog; kind is omitted when none is chosen. */
export function catalogPayload(roomCode, kind) {
  const normalized = normalizeKind(kind);
  return normalized ? { room_code: roomCode, kind: normalized } : { room_code: roomCode };
}

/** Ready-view count line, singular only for exactly one secret object. */
export function secretCountText(value) {
  const n = Number(value);
  const count = Number.isInteger(n) && n > 0 ? n : 0;
  return `${count} ${count === 1 ? 'objeto secreto' : 'objetos secretos'}`;
}

/** Real lot count from the subasta-catalog response; 0 means unusable. */
export function catalogCount(data) {
  if (!data || data.ok !== true) return 0;
  const n = Number(data.count);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/**
 * The catalog edge function still speaks in terms of the model (IA). The
 * screen may never show that wording, so every failure maps to short,
 * natural Spanish the host can act on.
 */
export function friendlyCatalogError(raw) {
  const text = typeof raw === 'string' ? raw : '';
  if (!text.trim()) return 'Algo salió mal. Intenta de nuevo.';
  if (/al menos 3 letras/i.test(text)) return ERROR_COPY;
  if (/l[íi]mite|ocupad|429/i.test(text)) {
    return 'El generador de catálogos está ocupado. Intenta de nuevo.';
  }
  if (/configurad|disponible/i.test(text)) {
    return 'El generador de catálogos no está disponible.';
  }
  if (/guardar/i.test(text)) return 'No se pudo guardar el tema. Intenta de nuevo.';
  if (/leer la sala|room not found|sala/i.test(text)) {
    return 'No se pudo leer la sala. Intenta de nuevo.';
  }
  if (/entrar a la subasta/i.test(text)) {
    return 'No se pudo entrar a la subasta. Intenta de nuevo.';
  }
  return 'No se pudo armar el catálogo. Intenta de nuevo.';
}

// Pure rules for the Subasta configuration screen
// (design/estilo-cartelera/04-subasta-config.html). No DOM, no Supabase:
// node --test exercises validation, the catalog count and the friendly
// error mapping (the server prompt is out of scope here).

export const MIN_THEME = 3;
export const MAX_THEME = 60;
export const ERROR_COPY = 'Escribe un tema de al menos 3 letras.';
export const CATALOG_TIMEOUT_MS = 75_000;
/** Lobby overlay lifetime: slightly above the 75 s client timeout so a dead
 *  or abandoned generation can never block joiners behind it forever. */
export const CATALOG_GENERATING_MAX_MS = 90_000;
export const CATALOG_TIMEOUT_COPY = 'Tardó demasiado en armar el catálogo. Intenta de nuevo.';
export const THEME_HELP = 'Un tema claro da mejores ítems.';
export const THEME_HELP_STRONG = 'Máx. 60 caracteres.';
export const THEME_HELP_ERROR = 'Escribe al menos 3 letras para armar el catálogo.';

/** True only while a Subasta catalog generation is genuinely in progress:
 *  lobby + subasta + theme + no catalog + a fresh generating marker written
 *  by the host before invoking the edge function. Missing/failed/stale markers
 *  hide the overlay so nobody is blocked behind it. */
export function catalogOverlayActive(row, now = Date.now()) {
  const config = row?.config;
  if (!row || row.state !== 'lobby') return false;
  if ((config?.game ?? 'impostor') !== 'subasta') return false;
  if (!config?.auction_theme || config?.catalog) return false;
  const started = typeof config?.catalog_generating_since === 'string'
    ? Date.parse(config.catalog_generating_since)
    : NaN;
  if (!Number.isFinite(started) || started > now + 10_000) return false;
  return now - started < CATALOG_GENERATING_MAX_MS;
}

/** A theme is valid with at least 3 non-space letters. */
export function themeValid(value) {
  return typeof value === 'string' && value.trim().length >= MIN_THEME;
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
  if (/tard[oó]|timeout|timed out|abort/i.test(text)) return CATALOG_TIMEOUT_COPY;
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

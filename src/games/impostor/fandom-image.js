/** Pure helpers to get the official character picture from a Fandom wiki. */
import { NAMES_ES } from '../../../scripts/names-es.mjs';

export const FANDOM_HOSTS = {
  disney: 'disney.fandom.com',
  pixar: 'pixar.fandom.com',
  bobesponja: 'spongebob.fandom.com',
  dragonball: 'dragonball.fandom.com',
};

const SPANISH_TO_ENGLISH = new Map(Object.entries(NAMES_ES).map(([en, es]) => [es, en]));

/** Packs hold Spanish names; fandom wikis use the English original. */
export function englishName(spanish) {
  const w = String(spanish ?? '').trim();
  return SPANISH_TO_ENGLISH.get(w) ?? w;
}

/** -> URL string, or null when the category has no fandom wiki. */
export function fandomUrl(word, categoryId) {
  if (!Object.hasOwn(FANDOM_HOSTS, categoryId)) return null;
  const params = new URLSearchParams({
    action: 'query',
    titles: englishName(word),
    prop: 'pageimages',
    piprop: 'thumbnail',
    pithumbsize: '480',
    redirects: '1',
    format: 'json',
  });
  // `origin=*` must stay literal for CORS.
  return `https://${FANDOM_HOSTS[categoryId]}/api.php?${params.toString().replace(/\+/g, '%20')}&origin=*`;
}

/** -> thumbnail URL | null. Never throws. */
export function parseFandomImage(json) {
  try {
    const pages = json?.query?.pages;
    if (!pages || typeof pages !== 'object') return null;
    for (const p of Object.values(pages)) {
      const src = p?.thumbnail?.source;
      if (typeof src === 'string' && src) return src;
    }
    return null;
  } catch {
    return null;
  }
}

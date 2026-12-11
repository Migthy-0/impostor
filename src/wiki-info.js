/** Pure helpers to look a card word up on Spanish Wikipedia. */

const FRANCHISES = {
  disney: 'Disney',
  pixar: 'Pixar',
  bobesponja: 'Bob Esponja',
  dragonball: 'Dragon Ball',
};

/** Search string: franchise packs add the franchise as context. */
export function buildQuery(word, categoryId) {
  const w = String(word ?? '').trim();
  const f = Object.hasOwn(FRANCHISES, categoryId) ? FRANCHISES[categoryId] : '';
  return f ? `${w} ${f}` : w;
}

export function buildUrl(query) {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: String(query ?? ''),
    gsrlimit: '1',
    prop: 'pageimages|extracts|info',
    inprop: 'url',
    exintro: '1',
    explaintext: '1',
    exsentences: '2',
    piprop: 'thumbnail',
    pithumbsize: '480',
    format: 'json',
    redirects: '1',
  });
  // `origin=*` must stay literal for CORS.
  return `https://es.wikipedia.org/w/api.php?${params.toString().replace(/\+/g, '%20')}&origin=*`;
}

/**
 * Exact-title lookup: ask Wikipedia for the page at the word's own title,
 * following its curated redirects. Unlike buildUrl this does not run a
 * full-text search, so the result is the redirect target itself (e.g.
 * "Pulpo" -> "Octopoda") and can be trusted without a title gate.
 */
export function buildExactUrl(word) {
  const params = new URLSearchParams({
    action: 'query',
    titles: String(word ?? '').trim(),
    redirects: '1',
    prop: 'pageimages|extracts|info',
    inprop: 'url',
    exintro: '1',
    explaintext: '1',
    exsentences: '2',
    piprop: 'thumbnail',
    pithumbsize: '480',
    format: 'json',
  });
  // `origin=*` must stay literal for CORS.
  return `https://es.wikipedia.org/w/api.php?${params.toString().replace(/\+/g, '%20')}&origin=*`;
}

/** -> { title, extract, image, url } | null. Never throws. */
export function parseInfo(json) {
  try {
    const pages = json?.query?.pages;
    if (!pages || typeof pages !== 'object') return null;
    const list = Object.values(pages).filter((p) => p && typeof p === 'object');
    list.sort((a, b) => (a.index ?? Infinity) - (b.index ?? Infinity));
    const page = list[0];
    if (!page) return null;
    const extract = typeof page.extract === 'string' ? page.extract.replace(/[\u200B-\u200D\uFEFF]/g, '').trim() : '';
    if (!extract) return null;
    return {
      title: typeof page.title === 'string' ? page.title : '',
      extract,
      image: page.thumbnail?.source || null,
      url: typeof page.fullurl === 'string' ? page.fullurl : '',
    };
  } catch {
    return null;
  }
}

const fold = (t) =>
  String(t ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * True when two folded words are the same, or differ only by the Spanish
 * plural suffixes "s"/"es" (tacos/taco, colores/color, tamal/tamales).
 * Exact equality is checked first so every previously accepted form still
 * matches; prefix/substring matches are intentionally NOT accepted.
 */
const pluralEquivalent = (a, b) =>
  a === b || a + 's' === b || b + 's' === a || a + 'es' === b || b + 'es' === a;

/**
 * Wikipedia's full-text search often lands on an article that only MENTIONS the
 * word ("Mate" -> "Cars 2"). The text is trusted only when the article title is
 * the word itself (or one of its alternative names), ignoring accents, case and
 * a trailing "(disambiguation)". AI words often differ only in number
 * ("tacos" -> "Taco"), so a folded singular/plural match is accepted too.
 */
export function titleMatches(word, title, alternatives = []) {
  const t = fold(title);
  if (!t) return false;
  return [word, ...alternatives].some((w) => {
    const f = fold(w);
    return f !== '' && pluralEquivalent(f, t);
  });
}

const ABBREVIATIONS = /\b(?:Dr|Dra|Sr|Sra|Srta|Mr|Mrs|Ud|Uds|etc|vs|aprox|núm|pág|a\. ?C|d\. ?C)$/i;

/** First sentence of a text, capped, so the info sheet stays short. */
export function firstSentence(text, max = 140) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  let end = -1;
  for (let i = 0; i < t.length; i++) {
    if (!'.!?'.includes(t[i])) continue;
    const next = t[i + 1];
    if (next !== undefined && next !== ' ') continue;
    if (t[i] === '.' && ABBREVIATIONS.test(t.slice(0, i))) continue;
    end = i + 1;
    break;
  }
  const sentence = end === -1 ? t : t.slice(0, end);
  return sentence.length > max ? `${sentence.slice(0, max).trimEnd()}…` : sentence;
}

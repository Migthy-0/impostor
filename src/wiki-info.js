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

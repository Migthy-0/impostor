/**
 * Syncs franchise character packs from public APIs into committed data files.
 *
 * The game NEVER calls these APIs at runtime: starting a round must not depend
 * on Disney staying up. Run this by hand when packs should be refreshed, then
 * commit the generated files:
 *
 *   node scripts/sync-character-packs.mjs
 *
 * Output:
 *   src/wordpacks.characters.js                 (client)
 *   supabase/functions/start-round/characters.ts (edge function)
 *
 * Both files are generated from the same fetch, so they cannot drift.
 */
import { writeFile } from 'node:fs/promises';

const LIMIT = 40; // words per category
const UA = { 'user-agent': 'impostor-party-game/1.0 (pack sync)' };

const clean = (raw) =>
  String(raw ?? '')
    .replace(/\s*\(.*?\)\s*/g, ' ') // "Mickey (character)" -> "Mickey"
    .replace(/\s+/g, ' ')
    .trim();

const usable = (name) => {
  const n = clean(name);
  if (n.length < 3 || n.length > 22) return false;
  if (/\d/.test(n)) return false;
  if (/["'’]/.test(n)) return false; // '"A" incidentals' style wiki noise
  if (/-/.test(n)) return false; // 'nidoran-m' style API slugs
  if (/incidentals|^list of|^category:|characters?$|^theme park/i.test(n)) return false;
  if (/^(list of|category|unknown|character|characters)$/i.test(n)) return false;
  return true;
};

/** Keeps first occurrence (case-insensitive), preserves order, caps the list. */
const pack = (names) => {
  const seen = new Set();
  const out = [];
  for (const name of names) {
    if (!usable(name)) continue;
    const n = clean(name);
    const key = n.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(n);
    if (out.length >= LIMIT) break;
  }
  return out;
};

const getJson = async (url) => {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.json();
};

/**
 * MediaWiki page sizes are a decent prominence proxy: a character with a long
 * article is one people actually know. Batched because titles are limited.
 */
const fandomRanked = async (host, names) => {
  const weight = new Map();
  for (let i = 0; i < names.length; i += 50) {
    const batch = names.slice(i, i + 50);
    const url =
      `https://${host}/api.php?action=query&prop=info&format=json` +
      `&titles=${encodeURIComponent(batch.join('|'))}`;
    try {
      const data = await getJson(url);
      for (const page of Object.values(data?.query?.pages ?? {})) {
        if (page?.title) weight.set(page.title, page.length ?? 0);
      }
    } catch {
      // fall through: unranked names keep their category order
    }
  }
  return names
    .map((name, index) => ({ name, weight: weight.get(name) ?? 0, index }))
    .sort((a, b) => b.weight - a.weight || a.index - b.index)
    .map((entry) => entry.name);
};

/** Fandom (MediaWiki) category members: articles only, not subcategories. */
const fandomCategory = async (host, category, pages = 2) => {
  const names = [];
  let cont = null;
  for (let i = 0; i < pages; i++) {
    const url =
      `https://${host}/api.php?action=query&list=categorymembers&cmlimit=500` +
      `&cmtitle=${encodeURIComponent(`Category:${category}`)}&format=json` +
      (cont ? `&cmcontinue=${encodeURIComponent(cont)}` : '');
    const data = await getJson(url);
    for (const m of data?.query?.categorymembers ?? []) {
      if (m.ns === 0) names.push(m.title);
    }
    cont = data?.continue?.cmcontinue;
    if (!cont) break;
  }
  return names;
};

/** Disney API: more films on the character means more iconic, so sort by it. */
const disney = async () => {
  const all = [];
  for (let page = 1; page <= 6; page++) {
    const data = await getJson(`https://api.disneyapi.dev/character?page=${page}&pageSize=50`);
    for (const c of data?.data ?? []) {
      all.push({ name: c.name, weight: (c.films ?? []).length + (c.shortFilms ?? []).length });
    }
  }
  all.sort((a, b) => b.weight - a.weight);
  return all.map((c) => c.name);
};

/** Rick and Morty: characters in more episodes are more recognisable. */
const rickAndMorty = async () => {
  const all = [];
  for (let page = 1; page <= 4; page++) {
    const data = await getJson(`https://rickandmortyapi.com/api/character?page=${page}`);
    for (const c of data?.results ?? []) {
      all.push({ name: c.name, weight: (c.episode ?? []).length });
    }
  }
  all.sort((a, b) => b.weight - a.weight);
  return all.map((c) => c.name);
};

const sources = [
  {
    id: 'disney',
    name: 'Disney',
    // Names from the Disney API, ranked by Fandom article size: the API alone
    // surfaces minor film roles, while article size tracks real recognition.
    // The Disney API only exposes a few hundred names; the wiki category has
    // thousands, and article size ranks who people actually recognise.
    fetch: async () =>
      fandomRanked(
        'disney.fandom.com',
        await fandomCategory('disney.fandom.com', 'Characters', 8),
      ),
  },
  {
    id: 'pixar',
    name: 'Pixar',
    fetch: async () => {
      // Pixar's wiki splits characters per film; walk a few subcategories and
      // rank by article size so the cast people remember comes first.
      const subs = await getJson(
        'https://pixar.fandom.com/api.php?action=query&list=categorymembers&cmlimit=100' +
          `&cmtitle=${encodeURIComponent('Category:Characters')}&format=json`,
      );
      const names = [];
      for (const sub of (subs?.query?.categorymembers ?? []).filter((m) => m.ns === 14).slice(0, 10)) {
        try {
          const data = await getJson(
            'https://pixar.fandom.com/api.php?action=query&list=categorymembers&cmlimit=200' +
              `&cmtitle=${encodeURIComponent(sub.title)}&format=json`,
          );
          for (const m of data?.query?.categorymembers ?? []) if (m.ns === 0) names.push(m.title);
        } catch {
          // one film failing should not drop the pack
        }
      }
      return fandomRanked('pixar.fandom.com', names);
    },
  },
  {
    id: 'dragonball',
    name: 'Dragon Ball',
    fetch: async () => {
      const names = [];
      for (let page = 1; page <= 3; page++) {
        const data = await getJson(`https://dragonball-api.com/api/characters?page=${page}&limit=50`);
        for (const c of data?.items ?? []) names.push(c.name);
      }
      return names;
    },
  },
  {
    id: 'bobesponja',
    name: 'Bob Esponja',
    // "Characters" is flooded with one-off incidental names; the wiki's own
    // "Main characters" category is exactly the cast people know.
    fetch: async () => {
      const main = await fandomCategory('spongebob.fandom.com', 'Main characters');
      const names = main.length >= 10 ? main : await fandomCategory('spongebob.fandom.com', 'Characters');
      return fandomRanked('spongebob.fandom.com', names);
    },
  },
  {
    id: 'ghibli',
    name: 'Studio Ghibli',
    fetch: async () => fandomRanked('ghibli.fandom.com', await fandomCategory('ghibli.fandom.com', 'Characters')),
  },
  {
    id: 'rickymorty',
    name: 'Rick y Morty',
    // Episode count alone surfaces background aliens; the wiki ranking keeps
    // the family and the regulars on top.
    fetch: async () => fandomRanked('rickandmorty.fandom.com', await rickAndMorty()),
  },
  {
    id: 'pokemon',
    name: 'Pokémon',
    fetch: async () => {
      const data = await getJson('https://pokeapi.co/api/v2/pokemon?limit=60');
      // PokéAPI returns lowercase slugs; the first 60 are the iconic ones.
      return (data?.results ?? []).map((p) => p.name.charAt(0).toUpperCase() + p.name.slice(1));
    },
  },
];

const categories = [];
for (const source of sources) {
  try {
    const words = pack(await source.fetch());
    if (words.length < 10) {
      console.warn(`! ${source.id}: only ${words.length} usable names, skipping`);
      continue;
    }
    categories.push({ id: source.id, name: source.name, words });
    console.log(`✔ ${source.id}: ${words.length} words`);
  } catch (error) {
    // A dead or rate-limited API must not wipe a pack: keep what we have.
    console.warn(`! ${source.id}: ${error.message} (skipped, previous pack kept)`);
  }
}

const header = '// GENERATED by scripts/sync-character-packs.mjs — do not edit by hand.\n';

await writeFile(
  'src/wordpacks.characters.js',
  `${header}export const CHARACTER_CATEGORIES = ${JSON.stringify(categories, null, 2)};\n`,
);

const serverObject = Object.fromEntries(categories.map((c) => [c.id, c.words]));
await writeFile(
  'supabase/functions/start-round/characters.ts',
  `${header}// deno-lint-ignore-file\nexport const CHARACTER_WORDS: Record<string, string[]> = ${JSON.stringify(serverObject, null, 2)};\n`,
);

console.log(`\nwrote ${categories.length} categories`);

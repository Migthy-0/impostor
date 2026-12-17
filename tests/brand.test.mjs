// Brand: the app is «Migthy Games», not «Mesa de Juegos». The rename covers
// the hub shell, every page title, the install sheet and the docs' brand
// specimen, while code identifiers, routes and storage keys stay untouched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (rel) => readFileSync(join(root, rel), 'utf8');

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

test('the hub topbar brand and default page title say Migthy Games', () => {
  const layout = read('src/layouts/Layout.astro');
  assert.match(
    layout,
    /<span class="hub-brand__name[^"]*">Migthy Games<\/span>/,
    'visible brand text in the hub topbar',
  );
  assert.match(
    layout,
    /const\s*\{\s*title\s*=\s*'Migthy Games'\s*\}\s*=\s*Astro\.props/,
    'default <title> for the hub',
  );
  assert.ok(!layout.includes('Mesa de Juegos'), 'layout brand is fully renamed');
});

test('every page title uses Migthy Games and keeps the existing title pattern', () => {
  const gameLayout = read('src/layouts/GameLayout.astro');
  assert.match(gameLayout, /<title>\{title\}<\/title>/, 'GameLayout renders the title prop');
  const titleProp = (file) => read(file).match(/<GameLayout[^>]*\btitle="([^"]+)"/)?.[1];
  assert.equal(titleProp('src/pages/subasta.astro'), 'Subasta · Migthy Games');
  assert.equal(titleProp('src/pages/impostor.astro'), 'Impostor · Migthy Games');
  assert.equal(titleProp('src/pages/basta.astro'), 'Basta · Migthy Games');
  const index = read('src/pages/index.astro');
  assert.match(index, /<Layout>/, 'index inherits the Layout default title (Migthy Games)');
  assert.doesNotMatch(index, /title=/, 'index does not override the default title');
});

test('the iOS install sheet announces «Instalar Migthy Games»', () => {
  const js = read('src/shared/install-prompt.js');
  assert.match(js, /aria-label'\s*,\s*'Instalar Migthy Games'\)/, 'sheet dialog label');
});

test('no «Mesa de Juegos» remains anywhere in src/', () => {
  const offenders = walk(join(root, 'src'))
    .map((file) => ({ file, text: readFileSync(file, 'utf8') }))
    .filter(({ text }) => /mesa de juegos/i.test(text))
    .map(({ file }) => file.slice(root.length));
  assert.deepEqual(offenders, [], 'old brand leaked into src');
});

test('hub entrance animations release the element when they finish', () => {
  // tailwind-animations declares fade-in-up with fill-mode `both`, which keeps
  // the final keyframe (transform/opacity) applied forever and leaves tilted
  // cards on a compositor layer. The hub overrides it with `backwards`: the
  // delayed start state still applies, but after the animation ends the card
  // returns to its plain styles (including the coming-soon opacity).
  const css = read('src/styles/tailwind.css');
  const decl = css.match(/--animate-fade-in-up:\s*([^;]+);/);
  assert.ok(decl, 'tailwind.css overrides the fade-in-up animation definition');
  assert.match(decl[1], /\bbackwards\b/, 'finished entrance animations stop applying styles');
  assert.doesNotMatch(decl[1], /\bboth\b/, 'fill-mode both must not persist after finishing');

  const index = read('src/pages/index.astro');
  const animated = [...index.matchAll(/class="([^"]*\bmotion-safe:animate-fade-in-up\b[^"]*)"/g)];
  assert.equal(animated.length, 7, 'hero kicker, title, subtitle and four cards animate in');
  for (const [, cls] of animated) {
    assert.doesNotMatch(cls, /\bwill-change-/, 'animated elements do not keep a will-change layer hint');
  }
});

test('hub game cards keep their tilt, stagger, hover lift and reduced-motion contract', () => {
  const index = read('src/pages/index.astro').replace(/<!--[\s\S]*?-->/g, '');
  const cards = [...index.matchAll(/class="(game-card[^"]*)"/g)].map((match) => match[1]);
  assert.equal(cards.length, 4, 'three playable cards and the coming-soon card');
  const tilts = ['rotate-[-0.5deg]', 'rotate-[-0.8deg]', 'rotate-[0.6deg]', 'rotate-[0.8deg]'];
  const delays = [
    'motion-safe:animate-delay-200',
    'motion-safe:animate-delay-300',
    'motion-safe:animate-delay-400',
    'motion-safe:animate-delay-500',
  ];
  cards.forEach((cls, i) => {
    const tokens = cls.split(/\s+/);
    assert.ok(tokens.includes(tilts[i]), `card ${i + 1} keeps its tilt`);
    assert.ok(tokens.includes(delays[i]), `card ${i + 1} keeps its stagger delay`);
    assert.ok(tokens.includes('motion-safe:animate-fade-in-up'), `card ${i + 1} animates in`);
    for (const token of tokens) {
      if (/^(animate-|transition-|duration-|hover:)/.test(token)) {
        assert.ok(token.startsWith('motion-safe:'), `card ${i + 1} keeps ${token} behind motion-safe`);
      }
    }
  });
  for (const cls of cards.slice(0, 3)) {
    const tokens = cls.split(/\s+/);
    assert.ok(tokens.includes('relative'), 'playable cards are positioned so top offsets apply');
    assert.ok(tokens.includes('motion-safe:hover:-top-[3px]'), 'playable cards lift on hover');
    assert.ok(tokens.includes('motion-safe:transition-[top,box-shadow,border-color]'), 'hover lift transitions');
    assert.ok(tokens.includes('motion-safe:duration-150'), 'hover transition lasts 150ms');
    for (const token of tokens) {
      if (/translate|transition-transform/.test(token)) {
        assert.fail(`card lift must not promote a compositor layer: ${token}`);
      }
    }
  }
  assert.ok(!cards[3].includes('hover:-top-') && !cards[3].includes('hover:-translate-y'), 'coming-soon card stays non-interactive');
});

test('hub hero and game cards carry the cartelera copy verbatim', () => {
  const index = read('src/pages/index.astro');
  assert.match(index, /Noche de juegos/, 'hero kicker');
  assert.match(
    index,
    /Bienvenidos\s*<br\s*\/?>\s*a ciudad\s*<br\s*\/?>\s*batallas/,
    'poster hero title keeps its three lines',
  );
  assert.match(index, /Castiguense solitos\.\.\./, 'subtitle keeps the approved line');
  assert.doesNotMatch(index, /pero disfruten/, 'removed tail copy stays gone');
  assert.match(index, /Elige un juego/, 'games section title');
  assert.match(index, /Miente bonito… o delátate solito\./);
  assert.match(index, /Cómprate lo mejor… o quédate con lo que nadie quiso\./);
  assert.match(index, /Demuéstralo\.\.\. basta/, 'Basta card copy is back on the hub');
  assert.match(index, /lucide-static\/icons\/pencil-line\.svg\?raw/, 'Basta card imports its pencil icon');
  assert.match(index, /proximamente pa los que no saben ingles\.\.\./);
  assert.match(index, />Próximamente</, 'coming-soon badge');
  assert.match(index, /aria-label="Coming soon: próximamente"/, 'coming-soon group label');
  assert.match(index, /aria-disabled="true"/, 'coming-soon ticket is announced as disabled');
});

test('playable game cards are ordered Basta → Impostor → Subasta', () => {
  const index = read('src/pages/index.astro').replace(/<!--[\s\S]*?-->/g, '');
  const order = [...index.matchAll(/<a\b(?=[^>]*\bclass="[^"]*\bgame-card\b)[^>]*\bhref="(\/[^"?]*)"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(
    order,
    ['/basta/', '/impostor/', '/subasta/'],
    'the hub leads with Basta, then Impostor, then Subasta',
  );
});

test('the hub menu offers Impostor, Subasta and Basta', () => {
  const index = read('src/pages/index.astro');
  const rendered = index.replace(/<!--[\s\S]*?-->/g, '');
  const links = [...rendered.matchAll(/<a\b[^>]*\bhref="(\/[^"?]*)"/g)].map((match) => match[1]);
  assert.deepEqual(links, ['/basta/', '/impostor/', '/subasta/'], 'hub game list links to the three playable games');
  assert.match(rendered, /<a\b[^>]*\bhref="\/basta\/"[^>]*>/, 'Basta card links to its route');
  assert.match(rendered, />Basta</, 'Basta card is rendered');
});

test('hub game tickets show the Jugar CTA with the arrow and keep the cartelera structure', () => {
  const index = read('src/pages/index.astro').replace(/<!--[\s\S]*?-->/g, '');
  assert.match(index, /lucide-static\/icons\/arrow-right\.svg\?raw/, 'imports the lucide arrow');
  const ctas = [...index.matchAll(/>\s*Jugar\s*</g)];
  assert.equal(ctas.length, 3, 'each playable ticket carries the Jugar CTA');
  const arrows = [...index.matchAll(/set:html=\{arrowRight\}/g)];
  assert.equal(arrows.length, 3, 'each Jugar CTA ends with the arrow icon');
  const cards = [...index.matchAll(/class="(game-card[^"]*)"/g)].map((match) => match[1]);
  assert.equal(cards.length, 4, 'three playable tickets and the coming-soon ticket');
  for (const [i, card] of cards.slice(0, 3).entries()) {
    assert.match(card, /grid-cols-\[minmax\(0,1fr\)_5\.2rem\]/, `ticket ${i + 1} splits main + stub`);
    assert.match(card, /overflow-hidden/, `ticket ${i + 1} clips the notches`);
  }
  const stubs = [...index.matchAll(/border-l-2 border-dashed border-\[rgb\(216_180_254_\/_0\.3\)\]/g)];
  assert.equal(stubs.length, 3, 'three playable stubs share the cartelera perf line');
  assert.equal(
    [...index.matchAll(/border-l-2 border-dashed/g)].length,
    4,
    'every ticket (coming-soon included) carries a perforated stub divider',
  );
  assert.match(cards[3], /pointer-events-none/, 'coming-soon ticket stays non-interactive');
});

test('the hub keeps room codes and AI mentions out of the interface', () => {
  for (const file of ['src/pages/index.astro', 'src/layouts/Layout.astro']) {
    const text = read(file);
    assert.doesNotMatch(text, /\bIA\b|\bAI\b|inteligencia artificial/i, `${file} mentions AI`);
    assert.doesNotMatch(text, /c[oó]digo|comparte|copiar/i, `${file} shows room-code copy`);
    assert.doesNotMatch(text, /salas abiertas/i, `${file} uses the short Salas tab`);
  }
});

test('hub header carries a Salas tab linking to /salas and marks it current on that page', () => {
  const layout = read('src/layouts/Layout.astro');
  const nav = layout.match(/<nav\b[\s\S]*?<\/nav>/)?.[0] ?? '';
  assert.ok(nav, 'hub header has a nav landmark for the Salas tab');
  assert.match(nav, /aria-label="[^"]+"/, 'nav landmark is labelled for assistive tech');
  assert.match(
    nav,
    /<a\b[^>]*href="\/salas\/?"[^>]*>[\s\S]*?Salas[\s\S]*?<\/a>/,
    'Salas tab links to the salas route',
  );
  assert.match(layout, /aria-current=/, 'active Salas tab exposes aria-current');
  assert.match(layout, /Astro\.url\??\.pathname/, 'the layout derives the active state from the route');

  const salas = read('src/pages/salas.astro');
  assert.match(salas, /<Layout\b/, '/salas uses the hub Layout');
  assert.match(salas, /mountSalas/, '/salas mounts the shared cartelera');
});

test('README and design system title/intro use Migthy Games', () => {
  assert.match(read('README.md'), /^# Migthy Games$/m);
  assert.match(read('design/system.md'), /^# Migthy Games — Design System$/m);
  const html = read('design/system.html');
  assert.match(html, /<title>Migthy Games — Design System<\/title>/);
  assert.match(html, /<h1>Migthy Games — Design System<\/h1>/);
  assert.match(html, /<span class="hub-brand__name">Migthy Games<\/span>/);
  assert.match(html, /aria-label="Instalar Migthy Games"/);
  for (const file of ['README.md', 'design/system.md', 'design/system.html']) {
    assert.ok(!/mesa de juegos/i.test(read(file)), `${file} still says Mesa de Juegos`);
  }
});

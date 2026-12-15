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

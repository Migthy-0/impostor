// Vercel Web Analytics is rendered once in each page shell (Astro layouts are
// standalone HTML documents, not nested), so every page loads the insights
// script exactly once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');

const SHELLS = ['src/layouts/Layout.astro', 'src/layouts/GameLayout.astro'];

test('each page shell imports the Astro Analytics component', () => {
  for (const file of SHELLS) {
    const source = read(file);
    assert.match(
      source,
      /import\s+Analytics\s+from\s+['"]@vercel\/analytics\/astro['"]/,
      `${file} imports @vercel/analytics/astro`,
    );
  }
});

test('each page shell renders <Analytics /> exactly once', () => {
  for (const file of SHELLS) {
    const source = read(file);
    const rendered = source.match(/<Analytics\b/g) ?? [];
    assert.equal(rendered.length, 1, `${file} renders <Analytics /> once, got ${rendered.length}`);
    assert.match(source, /<Analytics\s*\/>/, `${file} renders the self-closing <Analytics />`);
  }
});

test('the two shells are independent, so no page loads Analytics twice', () => {
  assert.doesNotMatch(
    read('src/layouts/GameLayout.astro'),
    /\bLayout\b/,
    'GameLayout does not wrap Layout; each shell renders <Analytics /> itself',
  );
});

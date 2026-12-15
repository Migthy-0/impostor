// The discreet version footer: one build-time number sourced from
// package.json, rendered by one shared helper on the hub and both games.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const pkg = JSON.parse(read('package.json'));

function fakeDoc() {
  const nodes = [];
  const doc = {
    body: { append(node) { nodes.push(node); } },
    createElement(tag) {
      return {
        tag,
        className: '',
        attrs: {},
        textContent: '',
        setAttribute(k, v) { this.attrs[k] = v; },
      };
    },
    querySelector(selector) {
      if (selector === '[data-app-version]') {
        return nodes.find((n) => 'data-app-version' in n.attrs) ?? null;
      }
      return null;
    },
  };
  return { doc, nodes };
}

test('package.json carries the released three-number version', () => {
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
});

test('astro.config.mjs injects __APP_VERSION__ from package.json, not a hardcoded copy', () => {
  const config = read('astro.config.mjs');
  assert.match(config, /package\.json/, 'reads package.json as the single source of truth');
  assert.match(config, /__APP_VERSION__/, 'defines __APP_VERSION__');
  assert.doesNotMatch(config, new RegExp(`['"]${pkg.version.replace(/\./g, '\\.')}['"]`), 'version must not be hardcoded in the config');
});

test('the shared helper renders v<package version> and never hardcodes the number', async () => {
  const source = read('src/shared/app-version.js');
  assert.doesNotMatch(source, new RegExp(pkg.version.replace(/\./g, '\\.')), 'no hardcoded version copy in the module');

  const { createVersionBadge, versionLabel, mountVersionBadge } = await import('../src/shared/app-version.js');
  assert.equal(versionLabel(pkg.version), `v${pkg.version}`);

  const { doc, nodes } = fakeDoc();
  const node = createVersionBadge(doc, pkg.version);
  assert.equal(node.className, 'app-version');
  assert.equal(node.textContent, `v${pkg.version}`);
  assert.equal(node.attrs['data-app-version'], '');
  assert.equal(node.attrs['aria-hidden'], 'true');

  const mounted = mountVersionBadge(doc, pkg.version);
  assert.equal(nodes.length, 1, 'mounts once');
  assert.equal(mounted.textContent, `v${pkg.version}`);
  mountVersionBadge(doc, pkg.version);
  assert.equal(nodes.length, 1, 'idempotent: never duplicates the badge');
});

test('hub and game shells both install the shared badge', () => {
  const layout = read('src/layouts/Layout.astro');
  assert.match(layout, /app-version\.js/, 'hub imports the shared helper');
  assert.match(layout, /mountVersionBadge\(/, 'hub mounts the badge');

  const ui = read('src/shared/ui.js');
  assert.match(ui, /app-version\.js/, 'game UI imports the shared helper');
  assert.match(ui, /mountVersionBadge\(/, 'game UI mounts the badge');

  // Both game pages load ui.js (directly or through main.js).
  assert.match(read('src/pages/subasta.astro'), /ui\.js/);
  assert.match(read('src/games/impostor/main.js'), /ui\.js/);
  assert.match(read('src/pages/impostor.astro'), /main\.js/);
});

test('the badge styles exist on both stylesheets and stay out of the way', () => {
  // The game shell keeps its :root tokens (`--text-dim`); the hub's tokens are
  // Tailwind theme variables (`--color-*`, src/styles/tailwind.css).
  for (const { file, dim } of [
    { file: 'src/shared/styles/game-shell.css', dim: '--text-dim' },
    { file: 'src/styles/global.css', dim: '--color-text-dim' },
  ]) {
    const css = read(file);
    assert.match(css, /\.app-version\s*\{/, `${file} styles the badge`);
    const rule = css.slice(css.indexOf('.app-version {'), css.indexOf('}', css.indexOf('.app-version {')));
    assert.match(rule, /position:\s*fixed/);
    assert.match(rule, /pointer-events:\s*none/);
    assert.match(rule, new RegExp(`color:\\s*var\\(${dim}\\)`));
    assert.match(rule, /var\(--sab\)/, 'respects the bottom safe area');
  }
});

// Domain boundary: play.migthy.dev is the only custom domain of this games
// app. migthy.dev and www.migthy.dev belong to Ale's portfolio: this repository
// must not configure, serve or redirect them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const rawConfig = read('vercel.json');
const config = JSON.parse(rawConfig);

test('vercel.json keeps the existing Astro build, cleanUrls and header configuration', () => {
  assert.equal(config.buildCommand, 'pnpm build');
  assert.equal(config.outputDirectory, 'dist');
  assert.equal(config.framework, 'astro');
  assert.equal(config.cleanUrls, true);
  assert.deepEqual(
    config.headers,
    [
      {
        source: '/sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
      },
      {
        source: '/manifest.webmanifest',
        headers: [{ key: 'Content-Type', value: 'application/manifest+json' }],
      },
    ],
    'sw.js and manifest headers stay exactly in place',
  );
});

test('vercel.json declares no redirects', () => {
  assert.equal(
    Object.hasOwn(config, 'redirects'),
    false,
    'the redirects block is absent; migthy.dev is not redirected by this project',
  );
});

test('vercel.json never references the portfolio hosts migthy.dev or www.migthy.dev', () => {
  const portfolioHostPattern = /(^|[^a-z0-9.-])(?:www\.)?migthy\.dev(?![a-z0-9.-])/i;
  assert.doesNotMatch(
    rawConfig,
    portfolioHostPattern,
    'vercel.json must not reference migthy.dev or www.migthy.dev (play.migthy.dev is the only host for this app)',
  );
});

test('README documents play.migthy.dev as the only custom domain and portfolio ownership', () => {
  const readme = read('README.md');
  assert.match(readme, /https:\/\/play\.migthy\.dev/, 'documents the games custom domain');
  assert.match(readme, /portfolio/i, 'states that migthy.dev belongs to the portfolio');
  assert.match(
    readme,
    /migthy\.dev/,
    'names migthy.dev',
  );
  assert.match(readme, /www\.migthy\.dev/, 'names www.migthy.dev');
  assert.match(
    readme,
    /portfolio[\s\S]{0,400}(?:not served|never served|not redirected|never redirected)|(?:not served|never served|not redirected|never redirected)[\s\S]{0,400}portfolio/i,
    'states the portfolio hosts are not served or redirected by this project',
  );
  assert.match(
    readme,
    /(?:detach|remove)[\s\S]{0,160}Vercel project|Vercel project[\s\S]{0,160}(?:detach|remove)/i,
    'explains that still-attached portfolio hosts must be detached in Vercel project settings',
  );
  assert.doesNotMatch(
    readme,
    /vercel\.json declares permanent \(308\) host-aware redirects/i,
    'README no longer claims this repository redirects the portfolio hosts',
  );
  assert.match(readme, /gaming-migthy\.vercel\.app/, 'keeps the production vercel.app alias');
  assert.match(readme, /migthy-gaming\.vercel\.app/, 'documents the migthy-gaming alias');
  assert.match(readme, /migthy-playground\.vercel\.app/, 'documents the migthy-playground alias');
  assert.match(readme, /preview/i, 'notes preview URLs are served directly');
  assert.match(readme, /localhost/, 'notes localhost is served directly');
  assert.doesNotMatch(
    readme,
    /Production runs on Vercel at <https:\/\/gaming-migthy\.vercel\.app>/,
    'gaming-migthy.vercel.app is no longer described as the primary address',
  );
});

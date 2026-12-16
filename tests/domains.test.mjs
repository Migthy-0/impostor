// Domain unification: play.migthy.dev is the primary origin. The legacy
// migthy.dev hosts redirect permanently to it from vercel.json, preserving
// path and query, without touching Vercel preview URLs or localhost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const config = JSON.parse(read('vercel.json'));
const legacyHosts = ['migthy.dev', 'www.migthy.dev'];
const primary = 'https://play.migthy.dev';

test('vercel.json keeps the existing Astro build and header configuration', () => {
  assert.equal(config.buildCommand, 'pnpm build');
  assert.equal(config.outputDirectory, 'dist');
  assert.equal(config.framework, 'astro');
  assert.equal(config.cleanUrls, true);
  assert.equal(config.headers.length, 2, 'sw.js and manifest headers stay in place');
});

test('legacy migthy.dev hosts redirect permanently to play.migthy.dev preserving path and query', () => {
  assert.ok(Array.isArray(config.redirects), 'vercel.json declares redirects');
  for (const host of legacyHosts) {
    const redirect = config.redirects.find((entry) =>
      entry.has?.some((h) => h.type === 'host' && h.value === host),
    );
    assert.ok(redirect, `missing redirect for host ${host}`);
    assert.equal(redirect.source, '/:path*', `${host} matches every path including /`);
    assert.equal(
      redirect.destination,
      `${primary}/:path*`,
      `${host} keeps the path and does not pin or drop the query string`,
    );
    assert.equal(redirect.permanent, true, `${host} redirect is permanent (308)`);
    assert.deepEqual(
      redirect.has,
      [{ type: 'host', value: host }],
      `${host} redirect is host-aware and matches only that host`,
    );
  }
});

test('redirects never capture play.migthy.dev, preview URLs or localhost', () => {
  for (const redirect of config.redirects ?? []) {
    const hosts = (redirect.has ?? [])
      .filter((h) => h.type === 'host')
      .map((h) => h.value);
    assert.ok(hosts.length > 0, 'every redirect is host-gated, never a catch-all');
    for (const host of hosts) {
      assert.ok(legacyHosts.includes(host), `unexpected redirected host: ${host}`);
      assert.doesNotMatch(host, /localhost|127\.0\.0\.1|vercel\.app|play\.migthy\.dev/);
    }
  }
});

test('README documents the primary domain, legacy redirects and current aliases', () => {
  const readme = read('README.md');
  assert.match(readme, /https:\/\/play\.migthy\.dev/, 'documents the primary domain');
  assert.match(readme, /migthy\.dev[^\n]*www\.migthy\.dev|www\.migthy\.dev[^\n]*migthy\.dev/, 'documents both legacy hosts');
  assert.match(readme, /vercel\.json/, 'points to the repository redirect configuration');
  assert.match(readme, /gaming-migthy\.vercel\.app/, 'keeps the production vercel.app alias');
  assert.match(readme, /migthy-gaming\.vercel\.app/, 'documents the migthy-gaming alias');
  assert.match(readme, /migthy-playground\.vercel\.app/, 'documents the migthy-playground alias');
  assert.match(readme, /preview/i, 'notes preview URLs are unaffected');
  assert.match(readme, /localhost/, 'notes localhost is unaffected');
  assert.doesNotMatch(
    readme,
    /Production runs on Vercel at <https:\/\/gaming-migthy\.vercel\.app>/,
    'gaming-migthy.vercel.app is no longer described as the primary address',
  );
});

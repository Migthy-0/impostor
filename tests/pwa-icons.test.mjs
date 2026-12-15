import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const png = (rel) => readFileSync(new URL(rel, root));

function pngInfo(rel) {
  const buf = png(rel);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${rel} is not a PNG`);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `${rel} has no IHDR`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf[25],
    hasAlphaChannel: buf[25] === 4 || buf[25] === 6,
  };
}

const ICONS = [
  { file: 'public/icon-192.png', size: 192 },
  { file: 'public/icon-512.png', size: 512 },
  { file: 'public/apple-touch-icon.png', size: 180 },
  { file: 'public/icon-maskable-512.png', size: 512 },
];

test('every advertised icon file exists as a PNG of the exact size', () => {
  for (const { file, size } of ICONS) {
    assert.ok(existsSync(new URL(file, root)), `missing ${file}`);
    const info = pngInfo(file);
    assert.equal(info.width, size, `${file} width`);
    assert.equal(info.height, size, `${file} height`);
  }
});

test('apple-touch-icon and maskable icon are full-bleed with no transparency', () => {
  for (const file of ['public/apple-touch-icon.png', 'public/icon-maskable-512.png']) {
    const info = pngInfo(file);
    assert.equal(info.hasAlphaChannel, false, `${file} must be opaque (no alpha channel)`);
  }
});

test('favicon.svg is the chosen < M > monogram, not the old gold glyph', () => {
  const svg = read('public/favicon.svg');
  assert.match(svg, /<svg\b/);
  assert.match(svg, /viewBox="0 0 512 512"/);
  assert.match(svg, /#d8b4fe/i, 'keeps the lilac M stroke');
  assert.match(svg, /#a855f7/i, 'keeps the violet keys');
  assert.doesNotMatch(svg, /#f7c948/i, 'old gold icon leaked through');
  assert.match(svg, /M 180 340 L 180 176 L 256 276 L 332 176 L 332 340/, 'the geometric M path');
});

test('the manifest advertises any icons plus the maskable icon', () => {
  const config = read('astro.config.mjs');
  const iconsBlock = config.slice(config.indexOf('icons:'), config.indexOf('],', config.indexOf('icons:')) + 2);
  assert.match(iconsBlock, /src:\s*['"]\/icon-192\.png['"][^}]*sizes:\s*['"]192x192['"][^}]*purpose:\s*['"]any['"]/);
  assert.match(iconsBlock, /src:\s*['"]\/icon-512\.png['"][^}]*sizes:\s*['"]512x512['"][^}]*purpose:\s*['"]any['"]/);
  assert.match(iconsBlock, /src:\s*['"]\/icon-maskable-512\.png['"][^}]*sizes:\s*['"]512x512['"][^}]*purpose:\s*['"]maskable['"]/);
});

test('every HTML shell links the SVG favicon and the apple-touch-icon', () => {
  for (const file of ['src/layouts/Layout.astro', 'src/layouts/GameLayout.astro']) {
    const html = read(file);
    assert.match(html, /<link\s+rel="icon"[^>]*href="\/favicon\.svg"/, `${file} favicon link`);
    assert.match(html, /<link\s+rel="apple-touch-icon"[^>]*href="\/apple-touch-icon\.png"/, `${file} apple-touch-icon link`);
  }
});

test('the manifest carries the Migthy Games installed identity', () => {
  const config = read('astro.config.mjs');
  const manifest = config.slice(config.indexOf('manifest: {'), config.indexOf('icons:', config.indexOf('manifest: {')));
  const name = manifest.match(/\bname:\s*['"]([^'"]+)['"]/);
  const shortName = manifest.match(/\bshort_name:\s*['"]([^'"]+)['"]/);
  assert.equal(name?.[1], 'Migthy Games', 'manifest name');
  assert.equal(shortName?.[1], 'Migthy Games', 'manifest short_name');
  assert.ok(shortName[1].length <= 12, `manifest short_name must be <= 12 chars, got ${shortName[1].length}`);
});

test('every HTML shell sets the installed iOS and app name to Migthy Games', () => {
  for (const file of ['src/layouts/Layout.astro', 'src/layouts/GameLayout.astro']) {
    const html = read(file);
    assert.match(
      html,
      /<meta\s+name="apple-mobile-web-app-title"\s+content="Migthy Games"/,
      `${file} apple-mobile-web-app-title`,
    );
    assert.match(
      html,
      /<meta\s+name="application-name"\s+content="Migthy Games"/,
      `${file} application-name`,
    );
  }
});

test('the manifest is declared in Spanish and every page declares lang es', () => {
  const config = read('astro.config.mjs');
  const manifest = config.slice(config.indexOf('manifest: {'), config.indexOf('icons:', config.indexOf('manifest: {')));
  assert.match(manifest, /lang:\s*['"]es['"]/, 'manifest lang is es');
  assert.doesNotMatch(manifest, /lang:\s*['"]en['"]/, 'old English manifest lang is gone');
  for (const file of ['src/layouts/Layout.astro', 'src/layouts/GameLayout.astro']) {
    assert.match(read(file), /<html\s+lang="es"/, `${file} html lang es`);
  }
  for (const page of ['src/pages/impostor.astro', 'src/pages/subasta.astro', 'src/pages/basta.astro']) {
    assert.match(read(page), /<GameLayout\b/, `${page} uses GameLayout`);
  }
});

// Published docs drift: README's displayed release version must match
// package.json (the single source of truth) and the already-committed Astro
// Games task bookkeeping must no longer claim T4 is uncommitted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const pkg = JSON.parse(read('package.json'));

test('README displays the package.json release version, not a stale number', () => {
  const readme = read('README.md');
  assert.match(
    readme,
    new RegExp(`\`v${pkg.version.replace(/\./g, '\\.')}\``),
    `README should mention v${pkg.version}`,
  );
  assert.doesNotMatch(readme, /`v2\.8\.2`/, 'stale v2.8.2 display copy is gone');
  assert.doesNotMatch(readme, /`v2\.9\.0`/, 'stale v2.9.0 display copy is gone');
  assert.doesNotMatch(readme, /`v2\.9\.1`/, 'stale v2.9.1 display copy is gone');
  assert.doesNotMatch(readme, /`v2\.10\.0`/, 'stale v2.10.0 display copy is gone');
  assert.doesNotMatch(readme, /`v2\.10\.1`/, 'stale v2.10.1 display copy is gone');
  assert.doesNotMatch(readme, /`v2\.11\.0`/, 'stale v2.11.0 display copy is gone');
  assert.doesNotMatch(readme, /`v2\.11\.1`/, 'stale v2.11.1 display copy is gone');
  assert.doesNotMatch(readme, /`v2\.11\.2`/, 'stale v2.11.2 display copy is gone');
  assert.doesNotMatch(readme, /`v2\.12\.0`/, 'stale v2.12.0 display copy is gone');
});

test('astro-games task bookkeeping reflects the committed T4 documentation', () => {
  const tasks = read('odd/tasks/astro-games.md');
  const t4 = tasks.split('\n').find((line) => /^- T4\b/.test(line));
  assert.ok(t4, 'astro-games.md still has a T4 line');
  assert.doesNotMatch(t4, /pendiente|sin commitear/i, 'T4 no longer claims the work is uncommitted');
  assert.match(t4, /Commit:\s*`[0-9a-f]{7,}`/, 'T4 records its commit hash');
});

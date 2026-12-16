import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';

/**
 * Static guard for the Subasta in-game background («Casa de subastas»):
 * the violet spotlight cone must not reach this screen, the three decorative
 * layers must stay pure CSS scoped to .subasta-game (absent from every other
 * screen), pointer-events none, static under reduced motion, and the markup
 * must live only in the Subasta in-game screen module.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const SUB_GAME_CSS = read('src/games/subasta/subasta-game.css');
const GAME_SHELL_CSS = read('src/shared/styles/game-shell.css');
const SUB_SCREEN_JS = read('src/games/subasta/screens/subasta.js');

const LAYERS = ['auction-valance', 'auction-stage-frame', 'auction-plinth'];

function filesIn(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesIn(full));
    else out.push(full);
  }
  return out;
}

function cssRules(css) {
  const clean = stripComments(css);
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = re.exec(clean))) {
    const selector = match[1].trim();
    if (!selector || selector.startsWith('@') || selector.includes('%')) continue;
    rules.push({ selector, body: match[2] });
  }
  return rules;
}

test('the old spotlight cone and ambient glow no longer target the Subasta game screen', () => {
  const rules = cssRules(GAME_SHELL_CSS);
  const sharedScreenRules = rules.filter((r) => r.selector.includes('.screen:not(.home)'));
  assert.ok(sharedScreenRules.length >= 3, 'expected the shared screen cone/glow rules to exist');
  for (const rule of sharedScreenRules) {
    for (const part of rule.selector.split(',').map((s) => s.trim())) {
      if (!part.includes('.screen:not(.home)')) continue;
      assert.match(
        part,
        /:not\(\.subasta-game\)/,
        `shared screen rule "${part}" still paints the Subasta game screen`,
      );
    }
  }
  assert.doesNotMatch(
    SUB_GAME_CSS,
    /\.screen\.subasta-game::before\b/,
    'Subasta game screen must not define a spotlight cone pseudo-element',
  );
  assert.doesNotMatch(
    SUB_GAME_CSS,
    /clip-path\s*:\s*polygon/,
    'Subasta game screen must not reintroduce a clipped spotlight beam',
  );
});

test('the auction-house background has its own Subasta-scoped ambient background and decorative layers', () => {
  const rules = cssRules(SUB_GAME_CSS);
  const screenRules = rules.filter((r) => r.selector.includes('.screen.subasta-game'));
  assert.ok(
    screenRules.some((r) => /background\s*:/.test(r.body)),
    'the Subasta game screen must paint its own auction-house background',
  );

  for (const layer of LAYERS) {
    const scoped = rules.filter((r) => r.selector.includes(`.${layer}`));
    assert.ok(scoped.length > 0, `missing CSS for .${layer}`);
    for (const rule of scoped) {
      for (const part of rule.selector.split(',').map((s) => s.trim())) {
        if (!part.includes(`.${layer}`)) continue;
        assert.match(part, /\.subasta-game/, `.${layer} rule "${part}" is not scoped to .subasta-game`);
      }
      assert.doesNotMatch(rule.body, /animation\s*:/, `.${layer} must stay static`);
    }
    assert.ok(
      scoped.some((r) => /pointer-events\s*:\s*none/.test(r.body)),
      `.${layer} must ignore pointer events`,
    );
  }
  assert.ok(
    rules.some((r) => r.selector.includes('.lot-stage') && /position\s*:\s*relative/.test(r.body)),
    'the lot stage wrapper must anchor the pedestal',
  );
  assert.doesNotMatch(SUB_GAME_CSS, /url\s*\(/, 'the background must be pure CSS with no external assets');
});

test('background layers stay behind content, the hem clears the headline and the pedestal reserves its space', () => {
  const rules = cssRules(SUB_GAME_CSS);
  const exact = (selector) => rules.find((r) => r.selector.trim() === selector);
  const backdrop = exact('.subasta-game .auction-backdrop');
  const stage = exact('.subasta-game .stage');
  assert.ok(backdrop, 'the decorative backdrop wrapper rule is missing');
  assert.ok(stage, 'the stage stacking rule is missing');
  const zIndexOf = (rule) => Number(/z-index\s*:\s*(-?\d+)/.exec(rule.body)?.[1]);
  assert.ok(
    zIndexOf(backdrop) < zIndexOf(stage),
    'the backdrop must paint below the content stage',
  );
  assert.doesNotMatch(
    backdrop.body,
    /background\s*:|opacity\s*:/,
    'the backdrop wrapper must stay transparent so it never dims content',
  );
  for (const layer of LAYERS) {
    for (const rule of rules.filter((r) => r.selector.includes(`.${layer}`))) {
      const match = /z-index\s*:\s*(-?\d+)/.exec(rule.body);
      if (match) assert.ok(Number(match[1]) < zIndexOf(stage), `.${layer} sits above content`);
    }
  }

  const valance = exact('.subasta-game .auction-valance');
  assert.ok(valance, 'the valance rule is missing');
  const valanceHeight = Number(/height\s*:\s*(\d+(?:\.\d+)?)px/.exec(valance.body)?.[1]);
  assert.ok(valanceHeight > 0 && valanceHeight <= 140, 'the valance ends above the headline');
  for (const pseudo of ['::before', '::after']) {
    const rule = exact(`.subasta-game .auction-valance${pseudo}`);
    assert.ok(rule, `the valance hem ${pseudo} rule is missing`);
    const top = Number(/top\s*:\s*(\d+(?:\.\d+)?)px/.exec(rule.body)?.[1]);
    assert.ok(
      Number.isFinite(top) && top < valanceHeight / 2,
      `the hem ${pseudo} must sit in the upper valance, clear of the heading`,
    );
  }

  const lotStage = exact('.subasta-game .lot-stage');
  const plinth = exact('.subasta-game .auction-plinth');
  assert.ok(lotStage && /padding-bottom\s*:\s*0\.9rem/.test(lotStage.body), 'lot stage must reserve room');
  assert.ok(plinth && /bottom\s*:\s*0\b/.test(plinth.body), 'the plinth must stay inside its reserved box');
});

test('the decorative background markup only exists in the Subasta in-game screen', () => {
  for (const layer of LAYERS) {
    assert.match(SUB_SCREEN_JS, new RegExp(layer), `missing ${layer} markup in subasta.js`);
  }
  const allowed = new Set([
    'src/games/subasta/screens/subasta.js',
    'src/games/subasta/subasta-game.css',
  ]);
  const sources = filesIn(join(ROOT, 'src')).filter((file) =>
    /\.(js|mjs|astro|css|html)$/.test(file),
  );
  for (const file of sources) {
    const rel = relative(ROOT, file).split(sep).join('/');
    if (allowed.has(rel)) continue;
    const source = readFileSync(file, 'utf8');
    for (const layer of LAYERS) {
      assert.equal(
        source.includes(layer),
        false,
        `${layer} must not exist on another screen (${rel})`,
      );
    }
  }
});

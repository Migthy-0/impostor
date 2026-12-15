// The pure half of src/shared/viewport.js: turn raw browser numbers into the CSS
// variables the layout uses. The DOM half (listeners, ResizeObserver, the
// diagnostics panel) is exercised by e2e/mobile.spec.mjs.
//
// Why the numbers are not taken for granted: in the installed app on Ale's
// Pixel 9 neither 100dvh nor env(safe-area-inset-bottom) matched what the
// system actually gave the page — the dock buttons sat half under the gesture
// band and the topbar looked twice as tall as it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EDGE_NAV_GAP,
  EDGE_NAV_RESERVE,
  LONG_PRESS_MS,
  isStandalone,
  layoutVars,
  readViewport,
} from '../src/shared/viewport.js';

const ANDROID_15 = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36';

const fakeWindow = ({ standalone = false, android = true, ...rest } = {}) => ({
  innerWidth: 412,
  innerHeight: 915,
  visualViewport: { height: 915, width: 412, offsetTop: 0 },
  screen: { width: 412, height: 915, availHeight: 915 },
  navigator: { userAgent: android ? ANDROID_15 : 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/605.1.15' },
  matchMedia: (query) => ({ matches: standalone && query.includes('display-mode: standalone') }),
  ...rest,
});

// ---- The screen shell height ----------------------------------------------

test('the app height is the visual viewport, not the layout viewport', () => {
  // A phone with the browser keyboard or a system band over the page: the
  // visual viewport is what the user can actually see.
  const vars = layoutVars({ innerHeight: 915, visualViewportHeight: 875, screenHeight: 915 });
  assert.equal(vars.appH, 875);
});

test('without a usable visual viewport the app height falls back to innerHeight', () => {
  assert.equal(layoutVars({ innerHeight: 923 }).appH, 923);
  assert.equal(layoutVars({ innerHeight: 923, visualViewportHeight: 0 }).appH, 923);
  assert.equal(layoutVars({ innerHeight: 640.4, visualViewportHeight: null }).appH, 640);
});

test('with no measurement at all the CSS fallback is kept (0 means "do not set it")', () => {
  assert.equal(layoutVars({}).appH, 0);
  assert.equal(layoutVars({ innerHeight: 0, visualViewportHeight: 0 }).appH, 0);
  assert.equal(layoutVars({ innerHeight: 'nope', visualViewportHeight: undefined }).appH, 0);
});

// ---- The navigation band that env() does not report ------------------------

test('edge-nav: an installed Android app whose layout already reaches the screen bottom', () => {
  // Ale's Pixel 9: standalone, and the page is given the full 923 CSS px even
  // though the gesture band is painted on top of it.
  const vars = layoutVars({ innerHeight: 915, visualViewportHeight: 915, screenHeight: 915, standalone: true, android: true });
  assert.equal(vars.edgeNav, true);
});

test('edge-nav: not in a browser tab, where the browser chrome keeps innerHeight below the screen', () => {
  // 915 - 823 = 92 px of browser chrome: nothing is painted over the page.
  const tab = layoutVars({ innerHeight: 823, visualViewportHeight: 823, screenHeight: 915, standalone: false, android: true });
  assert.equal(tab.edgeNav, false);
});

test('edge-nav: the gap boundary is the documented one', () => {
  const at = (gap) =>
    layoutVars({ innerHeight: 915 - gap, visualViewportHeight: 915 - gap, screenHeight: 915, standalone: true, android: true });
  assert.equal(EDGE_NAV_GAP, 8);
  assert.equal(at(EDGE_NAV_GAP - 1).edgeNav, true, 'a gap under 8px means the page covers the whole screen');
  assert.equal(at(EDGE_NAV_GAP).edgeNav, false, '8px or more means real browser chrome');
});

test('edge-nav: standalone on a platform we cannot tell apart from Android does not reserve', () => {
  const ios = layoutVars({ innerHeight: 915, visualViewportHeight: 915, screenHeight: 915, standalone: true, android: false });
  assert.equal(ios.edgeNav, false);
});

test('edge-nav: needs both display-mode and a screen height to compare against', () => {
  assert.equal(layoutVars({ innerHeight: 915, visualViewportHeight: 915, screenHeight: 915, android: true }).edgeNav, false);
  assert.equal(
    layoutVars({ innerHeight: 915, visualViewportHeight: 915, standalone: true, android: true }).edgeNav,
    false,
  );
});

test('the edge reserve and the long press are the documented magnitudes', () => {
  assert.equal(EDGE_NAV_RESERVE, 48);
  assert.equal(LONG_PRESS_MS, 1200);
});

// ---- Reading a real window -------------------------------------------------

test('readViewport reads the live numbers and detects the installed app', () => {
  const installed = readViewport(fakeWindow({ standalone: true }));
  assert.deepEqual(installed, {
    innerWidth: 412,
    innerHeight: 915,
    visualViewportHeight: 915,
    screenHeight: 915,
    standalone: true,
    android: true,
  });

  const tab = readViewport(fakeWindow({ standalone: false }));
  assert.equal(tab.standalone, false);
  assert.equal(tab.android, true);
});

test('an iOS home screen app counts as standalone even without display-mode', () => {
  const ios = fakeWindow({ android: false, standalone: false });
  ios.navigator.standalone = true;
  assert.equal(isStandalone(ios), true);
});

test('isStandalone survives a window that cannot answer matchMedia', () => {
  assert.equal(isStandalone({ navigator: {} }), false);
  assert.equal(isStandalone({ matchMedia: () => { throw new Error('nope'); } }), false);
  assert.equal(isStandalone(undefined), false);
});

test('a window without visualViewport still yields the layout numbers', () => {
  const vars = layoutVars(readViewport({ innerHeight: 700, visualViewport: null }));
  assert.equal(vars.appH, 700);
  assert.equal(vars.edgeNav, false);
});

/**
 * Real viewport measurements, handed to the CSS as custom properties.
 *
 * Why this exists: the installed app is `display: standalone` and the pages ask
 * for `viewport-fit=cover`, so Android draws the page edge to edge. On Ale's
 * Pixel 9 neither `100dvh` nor `env(safe-area-inset-bottom)` described what the
 * system actually gave the page: the dock's buttons ended up half under the
 * gesture band, and the topbar looked twice as tall as it is (the screen
 * reserved 4.25rem + the status-bar inset, more than the bar takes). So we
 * measure and publish the numbers the CSS needs; every CSS rule keeps its
 * `100dvh` / `env()` value as the fallback for the very first paint.
 *
 * - `--app-h` — height of the area the user can actually see (the visual
 *   viewport, which also shrinks for the on-screen keyboard). It replaces
 *   `100dvh` / `100svh` wherever the screen shell took its height.
 * - `.edge-nav` on `<html>` — the navigation band is painted *over* the page
 *   and `env(safe-area-inset-bottom)` answers 0, which is exactly the case in
 *   Ale's screenshots. We detect it without env(): if the layout viewport
 *   already reaches the bottom of the physical screen
 *   (`screen.height - innerHeight < 8`), nothing (no browser chrome, no system
 *   bar area) is being subtracted, so the band must be sitting on top of us; we
 *   then reserve a strip at the bottom. A normal browser tab fails that test
 *   because the browser chrome keeps `innerHeight` well below `screen.height`.
 * - `--topbar-h` — height of the fixed top bar measured on the fly, so a screen
 *   reserves exactly what the bar occupies (a ResizeObserver re-measures when
 *   the bar changes with the system font size or a new screen mounts).
 * - `--edge-nav` — the bottom strip reserved when `.edge-nav` is on.
 *
 * The module is import-safe in node (unit tests): nothing touches `document` at
 * import time except the guarded auto-install at the very bottom.
 */

export const EDGE_NAV_GAP = 8;
export const EDGE_NAV_RESERVE = 48;
export const LONG_PRESS_MS = 1200;

const positive = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

/**
 * The CSS values, from raw numbers. Pure: every branch is unit-tested.
 * `appH === 0` means "no measurement yet" — the CSS fallback stays in charge.
 */
export function layoutVars({ innerHeight, visualViewportHeight, screenHeight, standalone, android } = {}) {
  const inner = positive(innerHeight);
  const visual = positive(visualViewportHeight);
  const screen = positive(screenHeight);
  // The visual viewport is the honest one (it excludes the on-screen keyboard);
  // innerHeight is what the layout got. dvh is supposed to equal the small
  // viewport height, and on Android it did not match either.
  const seen = visual ?? inner ?? 0;
  const edgeNav =
    Boolean(standalone) &&
    Boolean(android) &&
    inner !== null &&
    screen !== null &&
    screen - inner < EDGE_NAV_GAP;
  return { appH: Math.round(seen), edgeNav };
}

/** Home-screen web app: Chrome's display-mode, or iOS's own flag. */
export function isStandalone(win) {
  if (!win) return false;
  if (win.navigator?.standalone === true) return true;
  try {
    return Boolean(win.matchMedia?.('(display-mode: standalone)')?.matches);
  } catch {
    return false;
  }
}

/** Raw numbers from a window (real or a fake one in a test). */
export function readViewport(win) {
  const visual = win?.visualViewport;
  const screen = win?.screen ?? {};
  const userAgent = win?.navigator?.userAgent ?? '';
  return {
    innerWidth: win?.innerWidth ?? 0,
    innerHeight: win?.innerHeight ?? 0,
    visualViewportHeight: visual ? visual.height : null,
    screenHeight: screen.height,
    standalone: isStandalone(win),
    android: /Android/i.test(userAgent),
  };
}

/**
 * Publish `--app-h` and `.edge-nav`, and keep them current on every event that
 * can change them: resize, rotation, the visual viewport resizing (keyboard) and
 * the browser's own `resize` after a system bar appears.
 */
export function installViewport(win = globalThis.window, doc = globalThis.document) {
  if (!win || !doc?.documentElement) return null;
  if (win.__impostorViewport) return win.__impostorViewport;
  const root = doc.documentElement;
  root.style.setProperty('--edge-nav', `${EDGE_NAV_RESERVE}px`);

  // The app swaps screens by replacing the DOM, so the top bar is a new element
  // every time: watch the current one, and re-measure on every apply() so a
  // change that only the CSS knows about (system font size, pinned insets,
  // status bar appearing after the app resumes) still lands here.
  let bar = null;
  let observer = null;
  const setTopbar = (node) => {
    const height = node ? Math.round(node.getBoundingClientRect().height) : 0;
    if (height > 0) root.style.setProperty('--topbar-h', `${height}px`);
  };
  const measureTopbar = () => {
    const node = doc.querySelector('.topbar');
    if (node !== bar) {
      if (bar && observer) observer.unobserve(bar);
      bar = node;
      if (node && observer) observer.observe(node);
    }
    setTopbar(bar);
  };
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => {
      if (!bar?.isConnected) return measureTopbar();
      setTopbar(bar);
    });
  }
  if (typeof MutationObserver === 'function') {
    // Observe <html>, not <body>: ClientRouter replaces the whole body on
    // navigation, and this observer must keep watching the new one.
    new MutationObserver(measureTopbar).observe(root, { childList: true, subtree: true });
  }

  const apply = () => {
    const vars = layoutVars(readViewport(win));
    if (vars.appH > 0) root.style.setProperty('--app-h', `${vars.appH}px`);
    root.classList.toggle('edge-nav', vars.edgeNav);
    measureTopbar();
  };

  win.addEventListener('resize', apply);
  win.addEventListener('orientationchange', apply);
  win.addEventListener('focus', apply);
  doc.addEventListener('visibilitychange', apply);
  doc.addEventListener?.('astro:page-load', apply);
  win.visualViewport?.addEventListener?.('resize', apply);
  win.visualViewport?.addEventListener?.('scroll', apply);

  apply();
  win.__impostorViewport = apply;
  return apply;
}

// ---- Diagnostics: the real numbers, from the phone itself ------------------

/**
 * Everything we need to read on the device: the viewports, the screen, the
 * display mode, the measured `vh` family, the measured safe-area insets and the
 * values the module published. Hidden behind a long press on the music button.
 */
export function diagnostics(win = globalThis.window, doc = globalThis.document) {
  const visual = win.visualViewport;
  const screen = win.screen ?? {};
  const rootStyle = win.getComputedStyle(doc.documentElement);
  const probes = probe(doc);
  const px = (value) => `${Math.round(value * 10) / 10}px`;
  const mode = isStandalone(win) ? 'standalone: SÍ' : 'standalone: NO';

  return [
    `innerWidth/innerHeight  ${px(win.innerWidth)} x ${px(win.innerHeight)}`,
    `outerHeight             ${px(win.outerHeight)}`,
    `visualViewport          ${visual ? `${px(visual.width)} x ${px(visual.height)}` : 'no existe'}`,
    `visualViewport.offsetTop ${visual ? px(visual.offsetTop) : '—'}`,
    `screen                  ${px(screen.width)} x ${px(screen.height)}`,
    `screen.availHeight      ${px(screen.availHeight)}`,
    `devicePixelRatio        ${win.devicePixelRatio}`,
    mode,
    `100vh / 100dvh          ${px(probes.vh)} / ${px(probes.dvh)}`,
    `100svh / 100lvh         ${px(probes.svh)} / ${px(probes.lvh)}`,
    `env(safe-area-inset)    top ${px(probes.sat)} · bottom ${px(probes.sab)}`,
    `--app-h                 ${rootStyle.getPropertyValue('--app-h').trim() || '(sin medir)'}`,
    `--topbar-h              ${rootStyle.getPropertyValue('--topbar-h').trim() || '(sin medir)'}`,
    `edge-nav                ${doc.documentElement.classList.contains('edge-nav') ? 'SÍ' : 'NO'}`,
    `userAgent               ${win.navigator?.userAgent ?? ''}`,
  ];
}

/** Measured lengths of the viewport units and of the safe-area insets. */
function probe(doc) {
  const box = doc.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText =
    'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;overflow:hidden';
  const unit = (value) => {
    const node = doc.createElement('div');
    node.style.height = value;
    box.append(node);
    return () => node.getBoundingClientRect().height;
  };
  const vh = unit('100vh');
  const dvh = unit('100dvh');
  const svh = unit('100svh');
  const lvh = unit('100lvh');
  const inset = (side) => {
    const node = doc.createElement('div');
    node.style.cssText = `padding-${side}: env(safe-area-inset-${side}, 0px)`;
    box.append(node);
    return () => parseFloat(doc.defaultView.getComputedStyle(node)[`padding${side === 'top' ? 'Top' : 'Bottom'}`]) || 0;
  };
  const sat = inset('top');
  const sab = inset('bottom');
  doc.body.append(box);
  const measured = { vh: vh(), dvh: dvh(), svh: svh(), lvh: lvh(), sat: sat(), sab: sab() };
  box.remove();
  return measured;
}

/**
 * The hidden panel: tiny monospace, high contrast, dismissed by a tap anywhere
 * on it. Nothing else on screen changes — this is a maintenance view, not UI.
 */
export function openDiagnostics(win = globalThis.window, doc = globalThis.document) {
  const open = doc.querySelector('.vp-diag');
  if (open) {
    open.remove();
    return null;
  }
  const panel = doc.createElement('div');
  panel.className = 'vp-diag';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Diagnóstico de pantalla');
  panel.tabIndex = 0;
  for (const line of diagnostics(win, doc)) {
    const row = doc.createElement('div');
    row.textContent = line;
    panel.append(row);
  }
  const close = () => panel.remove();
  // The long press ends with a release; on a phone the panel may already sit
  // over the button, so ignore the first quarter second of taps.
  const openedAt = win.performance?.now?.() ?? Date.now();
  panel.addEventListener('click', () => {
    const now = win.performance?.now?.() ?? Date.now();
    if (now - openedAt > 250) close();
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
  doc.body.append(panel);
  panel.focus({ preventScroll: true });
  return panel;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  installViewport(window, document);
}

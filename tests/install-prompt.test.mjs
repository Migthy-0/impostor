// Install invitation: the hub button only appears when the browser offers the
// install prompt (or on iOS Safari, where the browser has its own manual share
// flow), and disappears for good once the app is installed or dismissed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  IOS_HINT,
  DISMISS_KEY,
  INSTALLED_KEY,
  SHARE_ICON_SVG,
  isIOS,
  initInstallPrompt,
} from '../src/shared/install-prompt.js';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const MAC_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const memory = () => {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
};

const tick = () => new Promise((done) => setTimeout(done, 0));

function makeNode(tag) {
  const attrs = new Map();
  const listeners = new Map();
  const node = {
    tagName: tag.toUpperCase(),
    className: '',
    hidden: false,
    textContent: '',
    innerHTML: '',
    children: [],
    parentNode: null,
    focused: false,
    attrs,
    setAttribute(name, value) {
      attrs.set(name, String(value));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    append(...children) {
      for (const child of children) {
        child.parentNode = node;
        node.children.push(child);
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) {
        fn({ type, target: node, preventDefault() {}, ...event });
      }
    },
    focus() {
      node.focused = true;
    },
    remove() {
      if (!node.parentNode) return;
      node.parentNode.children = node.parentNode.children.filter((child) => child !== node);
      node.parentNode = null;
    },
  };
  return node;
}

const allNodes = (node) => [node, ...node.children.flatMap(allNodes)];
const textOf = (node) => allNodes(node).map((n) => n.textContent).filter(Boolean).join(' ');

function fakeWindow({ ua = ANDROID_UA, standalone = false, iosStandalone = false, storage = memory(), maxTouchPoints = 0 } = {}) {
  const listeners = new Map();
  const win = {
    navigator: { userAgent: ua, maxTouchPoints },
    localStorage: storage,
    matchMedia(query) {
      return { matches: standalone && query.includes('display-mode: standalone') };
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) {
        fn({ type, target: win, preventDefault() {}, ...event });
      }
    },
  };
  if (iosStandalone) win.navigator.standalone = true;
  return win;
}

function fakeDocument(button) {
  const listeners = new Map();
  const body = makeNode('body');
  const doc = {
    body,
    createElement(tag) {
      return makeNode(tag);
    },
    querySelector(selector) {
      return selector === '[data-install-app]' ? button : null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) {
        fn({ type, target: doc, preventDefault() {}, ...event });
      }
    },
  };
  return doc;
}

function deferredPrompt() {
  let resolveChoice;
  const event = {
    prevented: false,
    promptCalls: 0,
    userChoice: new Promise((resolve) => {
      resolveChoice = resolve;
    }),
    preventDefault() {
      event.prevented = true;
    },
    prompt() {
      event.promptCalls += 1;
    },
  };
  return { event, resolveChoice };
}

// ---- Default state and the captured browser event -------------------------

test('the button is hidden by default and in a plain browser without a prompt', () => {
  const button = makeNode('button');
  button.hidden = false; // even if the markup forgot it, the controller hides it
  const win = fakeWindow();
  const doc = fakeDocument(button);

  initInstallPrompt(win, doc);
  assert.equal(button.hidden, true, 'no prompt available: never invite to install');

  const hub = read('src/pages/index.astro');
  const layout = read('src/layouts/Layout.astro');
  assert.match(layout, /data-install-app/, 'hub topbar renders the install button');
  assert.match(layout, /<button[^>]*data-install-app[^>]*\bhidden\b|<button[^>]*\bhidden\b[^>]*data-install-app/, 'markup starts hidden');
  assert.match(layout, />\s*Instalar\s*</, 'button copy is the approved short Spanish label');
  assert.match(layout, /aria-label="Instalar app"/, 'full label stays available to assistive tech');
  assert.match(layout, /lucide-static\/icons\/download\.svg\?raw/, 'uses the lucide download icon');
  assert.match(
    layout,
    /<header\b[^>]*\bhub-header\b[^>]*>[\s\S]*data-install-app[\s\S]*class="music-btn"[\s\S]*<\/header>/,
    'install pill sits in the hub topbar to the left of the speaker button',
  );
  assert.doesNotMatch(hub, /data-install-app/, 'install button left the hero');
  assert.doesNotMatch(hub, /lucide-static\/icons\/download\.svg\?raw/, 'download icon left the hero');
  for (const page of ['src/pages/impostor.astro', 'src/pages/subasta.astro']) {
    assert.doesNotMatch(read(page), /data-install-app/, 'games do not get the hub button');
  }
});

test('the install pill is compact in the topbar and collapses to icon-only on very narrow phones', () => {
  // The pill is Tailwind utilities in the hub layout (src/layouts/Layout.astro).
  const layout = read('src/layouts/Layout.astro');
  const start = layout.indexOf('data-install-app');
  assert.ok(start >= 0, 'Layout.astro renders the install pill');
  const button = layout.slice(layout.lastIndexOf('<button', start), layout.indexOf('</button>', start));
  assert.match(button, /\bh-11\b/, 'h-11 = 2.75rem matches the 44px speaker target');
  assert.doesNotMatch(button, /\bmt-(?:\[?1\.1rem\]?)\b/, 'no leftover hero offset');
  const label = layout.match(/<span class="[^"]*install-btn__label[^"]*">Instalar<\/span>/)?.[0] ?? '';
  assert.match(
    label,
    /\bmax-\[380px\]:hidden\b/,
    'icon-only pill below 380px keeps the aria-label and leaves room for the Salas tab',
  );
  const actions = layout.match(/class="[^"]*\bhub-actions\b[^"]*"/)?.[0] ?? '';
  assert.match(actions, /\bflex\b/, 'topbar actions share a row container');
});

test('beforeinstallprompt is prevented and kept, and only then is the button shown', () => {
  const button = makeNode('button');
  button.hidden = true;
  const win = fakeWindow();
  const doc = fakeDocument(button);
  initInstallPrompt(win, doc);

  const { event } = deferredPrompt();
  win.dispatch('beforeinstallprompt', event);

  assert.equal(event.prevented, true, 'the browser mini-banner is suppressed');
  assert.equal(button.hidden, false, 'the hub button takes its place');
});

test('a tap calls prompt(), waits for userChoice, then hides the button', async () => {
  const button = makeNode('button');
  const win = fakeWindow();
  const doc = fakeDocument(button);
  initInstallPrompt(win, doc);

  const { event, resolveChoice } = deferredPrompt();
  win.dispatch('beforeinstallprompt', event);
  assert.equal(button.hidden, false);

  button.dispatch('click');
  assert.equal(event.promptCalls, 1, 'prompt() is called exactly once');
  assert.equal(button.hidden, false, 'stays until the user answers the browser dialog');

  resolveChoice({ outcome: 'accepted' });
  await tick();
  assert.equal(button.hidden, true, 'hidden after the user choice resolves');
});

test('after a ClientRouter body swap the captured prompt moves to the new hub button', () => {
  const oldButton = makeNode('button');
  const win = fakeWindow();
  const doc = fakeDocument(oldButton);
  initInstallPrompt(win, doc);

  const { event } = deferredPrompt();
  win.dispatch('beforeinstallprompt', event);
  assert.equal(oldButton.hidden, false);

  const newButton = makeNode('button');
  newButton.hidden = true;
  initInstallPrompt(win, doc, { button: newButton });
  assert.equal(newButton.hidden, false, 'the new hub button shows the remembered prompt');

  oldButton.dispatch('click');
  assert.equal(event.promptCalls, 0, 'the old detached button stayed bound');
  assert.equal(newButton.hidden, false, 'an old-button tap hid the new invitation');

  newButton.dispatch('click');
  assert.equal(event.promptCalls, 1, 'the new hub button did not open the install prompt');
});

test('appinstalled hides the button forever', () => {
  const storage = memory();
  const button = makeNode('button');
  const win = fakeWindow({ storage });
  const doc = fakeDocument(button);
  initInstallPrompt(win, doc);

  win.dispatch('beforeinstallprompt', deferredPrompt().event);
  assert.equal(button.hidden, false);
  win.dispatch('appinstalled');
  assert.equal(button.hidden, true, 'hidden as soon as the app installs');
  assert.equal(storage.getItem(INSTALLED_KEY), '1', 'remembers the installation');

  // A later visit with the same storage never invites again, even if the
  // browser fires beforeinstallprompt again.
  const nextButton = makeNode('button');
  const nextWin = fakeWindow({ storage });
  initInstallPrompt(nextWin, fakeDocument(nextButton));
  nextWin.dispatch('beforeinstallprompt', deferredPrompt().event);
  assert.equal(nextButton.hidden, true, 'installed means never shown again');
});

// ---- Installed apps never see any invitation ------------------------------

test('never shown when already running standalone', () => {
  const button = makeNode('button');
  const win = fakeWindow({ standalone: true });
  initInstallPrompt(win, fakeDocument(button));
  win.dispatch('beforeinstallprompt', deferredPrompt().event);
  assert.equal(button.hidden, true, 'display-mode standalone: no invite');
});

test('never shown on iOS already installed to the home screen', () => {
  const button = makeNode('button');
  const win = fakeWindow({ ua: IPHONE_UA, iosStandalone: true });
  initInstallPrompt(win, fakeDocument(button));
  assert.equal(button.hidden, true, 'navigator.standalone: no invite');
});

// ---- iOS Safari: manual share instructions --------------------------------

test('iOS Safari shows the same button and opens the share instructions sheet', () => {
  assert.equal(IOS_HINT, 'Toca Compartir y luego "Agregar a inicio"');
  assert.match(SHARE_ICON_SVG, /lucide-share/, 'the sheet carries the share icon');

  const button = makeNode('button');
  const storage = memory();
  const win = fakeWindow({ ua: IPHONE_UA, storage });
  const doc = fakeDocument(button);
  initInstallPrompt(win, doc);

  assert.equal(button.hidden, false, 'iOS has no beforeinstallprompt but still gets the button');
  button.dispatch('click');

  const sheet = doc.body.children.find((child) => child.className.includes('install-sheet'));
  assert.ok(sheet, 'the instructions sheet opens on tap');
  assert.equal(sheet.getAttribute('role'), 'dialog');
  assert.match(textOf(sheet), /Toca Compartir y luego "Agregar a inicio"/);
  assert.ok(
    allNodes(sheet).some((node) => node.innerHTML.includes('lucide-share')),
    'the sheet includes the share icon',
  );

  doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(doc.body.children.includes(sheet), false, 'Escape closes the sheet');
  assert.equal(button.hidden, true, 'dismissing hides the invite');
  assert.equal(storage.getItem(DISMISS_KEY), '1', 'remembers the iOS dismissal');

  // No nagging on the next visit.
  const nextButton = makeNode('button');
  initInstallPrompt(fakeWindow({ ua: IPHONE_UA, storage }), fakeDocument(nextButton));
  assert.equal(nextButton.hidden, true, 'a dismissed iOS invite stays hidden');
});

test('the iOS sheet has a close button that dismisses it too', () => {
  const button = makeNode('button');
  const storage = memory();
  const doc = fakeDocument(button);
  initInstallPrompt(fakeWindow({ ua: IPHONE_UA, storage }), doc);

  button.dispatch('click');
  const sheet = doc.body.children.find((child) => child.className.includes('install-sheet'));
  const close = allNodes(sheet).find((node) => node.getAttribute('data-install-close') !== null);
  assert.ok(close, 'the sheet offers a Cerrar button');
  assert.match(close.textContent, /Cerrar/);
  close.dispatch('click');

  assert.equal(doc.body.children.includes(sheet), false);
  assert.equal(button.hidden, true);
  assert.equal(storage.getItem(DISMISS_KEY), '1');
});

test('iPadOS desktop UA with touch counts as iOS; a Mac without touch does not', () => {
  assert.equal(isIOS(fakeWindow({ ua: IPHONE_UA })), true);
  assert.equal(isIOS(fakeWindow({ ua: IPAD_DESKTOP_UA, maxTouchPoints: 5 })), true, 'iPadOS desktop UA + touch');
  assert.equal(isIOS(fakeWindow({ ua: IPAD_DESKTOP_UA, maxTouchPoints: 0 })), false, 'real Mac');
  assert.equal(isIOS(fakeWindow({ ua: MAC_UA })), false);

  const ipadButton = makeNode('button');
  initInstallPrompt(fakeWindow({ ua: IPAD_DESKTOP_UA, maxTouchPoints: 5 }), fakeDocument(ipadButton));
  assert.equal(ipadButton.hidden, false, 'iPadOS gets the iOS share flow');

  const macButton = makeNode('button');
  macButton.hidden = false;
  initInstallPrompt(fakeWindow({ ua: MAC_UA }), fakeDocument(macButton));
  assert.equal(macButton.hidden, true, 'a desktop without beforeinstallprompt stays hidden');
});

// ---- Copy stays respectful of Ale's existing text -------------------------

test('new copy never uses the forbidden word and the hub keeps its verbatim lines', () => {
  const hub = read('src/pages/index.astro');
  const module = read('src/shared/install-prompt.js');
  assert.doesNotMatch(hub, /puja/i);
  assert.doesNotMatch(module, /puja/i);
  assert.match(hub, /Castiguense solitos\.\.\./);
  assert.doesNotMatch(hub, /pero disfruten/);
  assert.match(hub, /Miente bonito… o delátate solito\./);
  assert.match(hub, /Cómprate lo mejor… o quédate con lo que nadie quiso\./);
});

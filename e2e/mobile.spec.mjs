// Phone layout check: no horizontal scroll, tap targets at least 44px.
// Read-only: it only opens the home screen and the join screen, so it never
// writes rooms or players. Point E2E_URL at any deployed build.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { phoneCheck, dockCheck } from './phone-check.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/impostor/';
const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const PHONES = [
  { name: 'android-360', width: 360, height: 800 },
  { name: 'iphone-390', width: 390, height: 844 },
];

for (const phone of PHONES) {
  test.describe(phone.name, () => {
    test.use({ viewport: { width: phone.width, height: phone.height }, isMobile: true, hasTouch: true });

    test('home has no horizontal overflow and big tap targets', async ({ page }) => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);

      const small = await page.evaluate(() =>
        [...document.querySelectorAll('button, a')]
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ text: el.textContent.trim().slice(0, 30), h: el.getBoundingClientRect().height }))
          .filter((b) => b.h > 0 && b.h < 44),
      );
      expect(small, 'buttons under 44px tall').toEqual([]);

      await phoneCheck(page, `${phone.name}-home`);
    });

    test('name and join screens fit the phone (no writes: stops before Continuar)', async ({ page }) => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Crear sala' }).click();
      await expect(page.getByPlaceholder('Tu nombre')).toBeVisible();
      await phoneCheck(page, `${phone.name}-name`);
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Unirme' }).click();
      await page.getByPlaceholder('Tu nombre').fill('Revision');
      await page.getByRole('button', { name: 'Continuar' }).click();
      await expect(page.getByPlaceholder('CÓDIGO')).toBeVisible();
      await phoneCheck(page, `${phone.name}-join`);
    });
  });
}

// The devices this family actually uses, from Ale's Pixel 9 report: the dock's
// primary actions must be on screen without scrolling, including with Android's
// larger system font (Chrome scales rem with it).
const DEVICES = [
  { name: 'android-360x640', width: 360, height: 640, deviceScaleFactor: 2 },
  { name: 'iphone-se-375x667', width: 375, height: 667, deviceScaleFactor: 2 },
  { name: 'iphone-390x844', width: 390, height: 844, deviceScaleFactor: 3 },
  { name: 'pixel9-412x915', width: 412, height: 915, deviceScaleFactor: 2.625 },
  { name: 'pixel9-412x915-text130', width: 412, height: 915, deviceScaleFactor: 2.625, textScale: 130 },
  { name: 'iphone-430x932', width: 430, height: 932, deviceScaleFactor: 3 },
  { name: 'landscape-844x390', width: 844, height: 390, deviceScaleFactor: 2 },
];

for (const device of DEVICES) {
  test.describe(`dock ${device.name}`, () => {
    test.use({
      viewport: { width: device.width, height: device.height },
      deviceScaleFactor: device.deviceScaleFactor,
      isMobile: true,
      hasTouch: true,
    });

    test('primary actions are on screen without scrolling', async ({ page }) => {
      // A larger system font must not push the dock's actions under the fold.
      const openHome = async () => {
        await page.goto(BASE, { waitUntil: 'networkidle' });
        if (device.textScale) {
          await page.addStyleTag({ content: `html { font-size: ${device.textScale}% }` });
        }
      };
      const noOverflow = async (label) => {
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${label}: horizontal overflow in px`).toBeLessThanOrEqual(0);
      };

      await openHome();
      await expect(page.getByRole('button', { name: 'Crear sala' })).toBeVisible();
      await dockCheck(page, `${device.name}-entry`);
      await noOverflow(`${device.name}-entry`);

      await page.getByRole('button', { name: 'Crear sala' }).click();
      await expect(page.getByPlaceholder('Tu nombre')).toBeVisible();
      await dockCheck(page, `${device.name}-name`);
      await noOverflow(`${device.name}-name`);

      await openHome();
      await page.getByRole('button', { name: 'Unirme' }).click();
      await page.getByPlaceholder('Tu nombre').fill('Revision');
      await page.getByRole('button', { name: 'Continuar' }).click();
      await expect(page.getByPlaceholder('CÓDIGO')).toBeVisible();
      await dockCheck(page, `${device.name}-join`);
      await noOverflow(`${device.name}-join`);
    });
  });
}

// Installed PWA: the manifest asks for display:standalone and the pages for
// viewport-fit=cover, so Android 15 draws the app edge to edge — the status bar
// and the gesture pill lie ON the page (Ale's Pixel 9: the dock buttons ended
// up under the pill). Playwright cannot emulate safe-area insets, so this pins
// the same custom properties the CSS feeds from env() and checks the layout
// clears them without pushing any button out of the screen.
test.describe('installed app safe areas', () => {
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });

  test('dock clears the gesture bar and the topbar the status bar', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    const viewport = await page.getAttribute('meta[name="viewport"]', 'content');
    expect(viewport, 'viewport meta opts into the safe areas').toContain('viewport-fit=cover');

    const read = () =>
      page.evaluate(() => {
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const dock = document.querySelector('.home-dock, .dock');
        const topbar = document.querySelector('.topbar');
        return {
          rem,
          dockPadBottom: parseFloat(getComputedStyle(dock).paddingBottom),
          topbarPadTop: parseFloat(getComputedStyle(topbar).paddingTop),
        };
      });

    // A browser tab reports no inset: the dock keeps its own breathing space.
    const flat = await read();
    expect(flat.dockPadBottom, 'dock keeps a 1rem minimum without insets').toBeGreaterThanOrEqual(1 * flat.rem);

    // Same phone, now with an Android gesture bar (34px) and status bar (44px).
    await page.addStyleTag({ content: ':root { --sab: 34px; --sat: 44px }' });
    await dockCheck(page, 'pwa-entry');
    const inset = await read();
    expect(inset.dockPadBottom, 'dock padding includes the gesture bar').toBeGreaterThanOrEqual(34 + 0.5 * inset.rem);
    // The topbar sits at y=0 and the status bar was drawn over it, so its own
    // top padding IS the inset: adding a rem on top of it made the bar twice
    // its height (Ale's Pixel 9 report).
    expect(Math.abs(inset.topbarPadTop - 44), 'the topbar pads exactly the status bar').toBeLessThanOrEqual(1);
    // And the screens reserve exactly the measured bar, not a guess. (The bar
    // grew when the insets were pinned; this browser does not deliver
    // ResizeObserver updates, so tell the page the viewport changed — the same
    // path a rotation or a status bar appearing takes on a real phone.)
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    const reserved = await page.evaluate(() => ({
      variable: getComputedStyle(document.documentElement).getPropertyValue('--topbar-h').trim(),
      measured: `${Math.round(document.querySelector('.topbar').getBoundingClientRect().height)}px`,
    }));
    expect(reserved.variable, 'the content offset equals the real topbar height').toBe(reserved.measured);
    // Nothing sits where the pill is: the actions stay above the gesture area.
    const abovePill = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('.home-dock .btn')].map((b) => b.getBoundingClientRect().bottom);
      return { lowest: Math.max(...buttons), limit: window.innerHeight - 34 };
    });
    expect(abovePill.lowest, 'entry actions stay above the gesture bar').toBeLessThanOrEqual(abovePill.limit);

    // The name screen (taller content) must also keep its action above the bar.
    await page.getByRole('button', { name: 'Crear sala' }).click();
    await expect(page.getByPlaceholder('Tu nombre')).toBeVisible();
    await dockCheck(page, 'pwa-name');
    const nameDock = await page.evaluate(() => {
      const dock = document.querySelector('.dock');
      const r = dock.getBoundingClientRect();
      return {
        pad: parseFloat(getComputedStyle(dock).paddingBottom),
        bottom: r.bottom,
        vh: window.innerHeight,
        rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
      };
    });
    expect(nameDock.pad, 'name dock padding includes the gesture bar').toBeGreaterThanOrEqual(
      34 + 0.5 * nameDock.rem,
    );
    expect(nameDock.bottom, 'name dock sits inside the screen').toBeLessThanOrEqual(nameDock.vh + 0.5);
    const nameButtons = await page.evaluate(() =>
      [...document.querySelectorAll('.dock .btn')].map((b) => Math.round(b.getBoundingClientRect().bottom)),
    );
    for (const bottom of nameButtons) {
      expect(bottom, 'name action stays above the gesture bar').toBeLessThanOrEqual(nameDock.vh - 34);
    }
  });
});

// The real phone gave the page a layout viewport taller than the area the user
// can see (a system band painted over it): 100dvh followed the layout viewport,
// so the dock sat under the band. src/viewport.js measures the visual viewport
// into --app-h and every screen shell takes its height from there.
test.describe('visual viewport shorter than the layout viewport', () => {
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });

  test('the dock and its buttons stay inside the area the user can see', async ({ page }) => {
    // 40px of system band over the page: visualViewport is shorter than
    // innerHeight, which is exactly what the screenshots showed.
    await page.addInitScript(() => {
      const viewport = window.visualViewport;
      if (!viewport) return;
      const descriptor = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height');
      Object.defineProperty(viewport, 'height', {
        configurable: true,
        get() {
          return descriptor.get.call(this) - 40;
        },
      });
    });
    await page.goto(BASE, { waitUntil: 'networkidle' });

    const measured = await page.evaluate(() => ({
      innerHeight: window.innerHeight,
      visualHeight: window.visualViewport.height,
      appHeight: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-h')),
    }));
    expect(measured.visualHeight, 'the emulated visual viewport is 40px shorter').toBe(measured.innerHeight - 40);
    expect(measured.appHeight, '--app-h follows the visual viewport').toBe(Math.round(measured.visualHeight));

    const dock = await page.evaluate(() => {
      const node = document.querySelector('.home-dock');
      const buttons = [...node.querySelectorAll('.btn')].map((b) => b.getBoundingClientRect().bottom);
      return { bottom: node.getBoundingClientRect().bottom, lowest: Math.max(...buttons) };
    });
    expect(dock.bottom, 'the dock ends where the visible area ends').toBeLessThanOrEqual(measured.visualHeight + 0.5);
    expect(dock.lowest, 'every entry action is inside the visible area').toBeLessThanOrEqual(
      measured.visualHeight + 0.5,
    );
    await dockCheck(page, 'visual-viewport-entry');

    // The same on a screen without a dock: the shell is the visible height too.
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Crear sala' }).click();
    await expect(page.getByPlaceholder('Tu nombre')).toBeVisible();
    // The screen slides in 8px while .screen-in runs: measure once it lands.
    await page.waitForTimeout(450);
    const nameDock = await page.evaluate(() => ({
      bottom: document.querySelector('.dock').getBoundingClientRect().bottom,
      visualHeight: window.visualViewport.height,
    }));
    expect(nameDock.bottom, 'the name dock ends where the visible area ends').toBeLessThanOrEqual(
      nameDock.visualHeight + 0.5,
    );
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
  });
});

// The other half of the installed-app problem: the system paints its
// navigation band on top of the page and env(safe-area-inset-bottom) answers 0
// (Ale's Pixel 9). Nothing can be measured from the page except that the layout
// viewport already reaches the bottom of the screen, so src/viewport.js adds
// .edge-nav to <html> and the dock keeps a reserved strip.
test.describe('navigation band painted over the page', () => {
  test.use({
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  });

  test('the dock reserves a strip even though env() reports no inset', async ({ page }) => {
    // The installed app: display-mode standalone, and the page is given the
    // whole screen (screen.height - innerHeight < 8).
    await page.addInitScript(() => {
      const original = window.matchMedia.bind(window);
      window.matchMedia = (query) => {
        const list = original(query);
        if (!query.includes('display-mode: standalone')) return list;
        return new Proxy(list, {
          get: (target, prop) =>
            prop === 'matches' ? true : typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop],
        });
      };
    });
    await page.goto(BASE, { waitUntil: 'networkidle' });

    const flags = await page.evaluate(() => ({
      edgeNav: document.documentElement.classList.contains('edge-nav'),
      gap: window.screen.height - window.innerHeight,
      envBottom: (() => {
        const probe = document.createElement('div');
        probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
        document.body.append(probe);
        const value = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
        probe.remove();
        return value;
      })(),
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
      dockPad: parseFloat(getComputedStyle(document.querySelector('.home-dock')).paddingBottom),
      dockBottom: document.querySelector('.home-dock').getBoundingClientRect().bottom,
      innerHeight: window.innerHeight,
    }));
    expect(flags.gap, 'the layout already covers the whole screen').toBeLessThan(8);
    expect(flags.envBottom, 'the platform reports no bottom inset').toBe(0);
    expect(flags.edgeNav, 'the edge-nav reserve is on').toBe(true);
    expect(flags.dockPad, 'the dock reserves the navigation band').toBeGreaterThanOrEqual(
      Math.max(48, flags.rem * 0.75),
    );
    expect(flags.dockBottom, 'the dock still ends at the bottom edge').toBeLessThanOrEqual(flags.innerHeight + 0.5);
    await dockCheck(page, 'edge-nav-entry');

    // A browser tab on the same phone must not reserve anything extra: the
    // browser chrome keeps innerHeight well below screen.height.
    await page.evaluate(() => {
      Object.defineProperty(window.screen, 'height', { value: window.innerHeight + 92, configurable: true });
      window.dispatchEvent(new Event('resize'));
    });
    expect(await page.evaluate(() => document.documentElement.classList.contains('edge-nav'))).toBe(false);
  });
});

// Hidden diagnostics: a long press on the music button shows the numbers we
// cannot read from a screenshot on Ale's phone (and must not toggle the music).
test.describe('screen diagnostics', () => {
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });

  test('a long press shows the panel without toggling the music', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    const music = page.locator('.music-btn').first();
    const before = await music.getAttribute('aria-pressed');
    const box = await music.boundingBox();

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1400);
    const panel = page.locator('.vp-diag');
    await expect(panel).toBeVisible();
    await page.mouse.up();
    await page.waitForTimeout(120);
    expect(await music.getAttribute('aria-pressed'), 'the hold did not toggle the music').toBe(before);

    const text = await panel.innerText();
    for (const label of [
      'innerWidth/innerHeight',
      'outerHeight',
      'visualViewport',
      'screen',
      'availHeight',
      'devicePixelRatio',
      'standalone',
      '100dvh',
      '100svh',
      'env(safe-area-inset)',
      '--app-h',
      '--topbar-h',
      'userAgent',
    ]) {
      expect(text, `the panel reports ${label}`).toContain(label);
    }
    const appH = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--app-h').trim(),
    );
    expect(text, 'the panel reports the --app-h the page is using').toContain(appH);
    await page.screenshot({ path: 'e2e/shots/diagnostics-panel.png' });

    // A tap anywhere on it closes it; the panel never grows the page.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
    // The release of the long press must not dismiss it either (phones dispatch
    // a click after the hold): the panel ignores taps for a quarter second.
    await page.waitForTimeout(300);
    await panel.click();
    await expect(page.locator('.vp-diag')).toHaveCount(0);

    // A normal tap still toggles the music.
    await music.click();
    expect(await music.getAttribute('aria-pressed'), 'a tap toggles the music').not.toBe(before);
  });
});

// Hub install invitation: in a normal browser tab it stays hidden until the
// browser offers beforeinstallprompt, then appears in the hub topbar to the
// left of the speaker button, on one row with the brand at 390 and 320.
for (const width of [390, 320]) {
  test.describe(`install button ${width}px`, () => {
    test.use({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });

    test('hidden until beforeinstallprompt, then visible in the topbar beside the speaker', async ({ page }) => {
      const hub = new URL('/', BASE).href;
      await page.goto(hub, { waitUntil: 'networkidle' });
      await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });

      const button = page.locator('.hub-header [data-install-app]');
      await expect(button, 'hidden before the browser offers the prompt').toBeHidden();

      await page.evaluate(() => {
        window.__installPrompted = 0;
        const event = new Event('beforeinstallprompt', { cancelable: true });
        event.prompt = () => {
          window.__installPrompted += 1;
        };
        event.userChoice = Promise.resolve({ outcome: 'accepted' });
        window.dispatchEvent(event);
      });
      await expect(button, 'shown after beforeinstallprompt').toBeVisible();
      await expect(button, 'accessible name is the full label').toHaveAttribute('aria-label', 'Instalar app');
      const label = button.locator('.install-btn__label');
      if (width <= 360) await expect(label, 'narrow phones collapse the pill to its icon').toBeHidden();
      else await expect(label).toBeVisible();
      if (width > 360) await expect(button).toContainText('Instalar');

      const header = page.locator('.hub-header');
      const headerBox = await header.boundingBox();
      const box = await button.boundingBox();
      const speakerBox = await header.locator('.music-btn').boundingBox();
      const brandBox = await header.locator('.hub-brand').boundingBox();
      expect(box, 'the install button has a box').not.toBeNull();
      expect(speakerBox, 'the speaker button has a box').not.toBeNull();
      expect(brandBox, 'the brand has a box').not.toBeNull();
      await expect(header.locator('.hub-brand__name'), 'topbar brand is Migthy Games').toHaveText('Migthy Games');
      const brandTruncated = await header.locator('.hub-brand__name').evaluate(
        (el) => el.scrollWidth - el.clientWidth,
      );
      expect(brandTruncated, 'brand text is not truncated at this width').toBeLessThanOrEqual(1);
      expect(box.height, 'install button tap target').toBeGreaterThanOrEqual(44);
      expect(Math.abs(box.height - speakerBox.height), 'pill matches the speaker height').toBeLessThanOrEqual(1);
      const intersects = (a, b) =>
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

      // Topbar row order: brand, install pill, then the speaker to its right.
      expect(intersects(box, speakerBox), 'install pill overlaps the speaker').toBe(false);
      expect(intersects(box, brandBox), 'install pill overlaps the brand').toBe(false);
      expect(box.x + box.width, 'pill sits to the left of the speaker').toBeLessThanOrEqual(speakerBox.x + 0.5);
      expect(speakerBox.x - (box.x + box.width), 'pill is right beside the speaker').toBeLessThanOrEqual(16);
      expect(brandBox.x + brandBox.width, 'brand stays left of the pill').toBeLessThanOrEqual(box.x + 0.5);
      const centerY = (b) => b.y + b.height / 2;
      expect(Math.abs(centerY(box) - centerY(speakerBox)), 'pill and speaker share a row').toBeLessThanOrEqual(1.5);
      expect(Math.abs(centerY(box) - centerY(brandBox)), 'brand shares the same row').toBeLessThanOrEqual(1.5);
      expect(headerBox.height, 'topbar never wraps to a second row').toBeLessThanOrEqual(80);
      for (const child of [brandBox, box, speakerBox]) {
        expect(child.y).toBeGreaterThanOrEqual(headerBox.y - 0.5);
        expect(child.x).toBeGreaterThanOrEqual(headerBox.x - 0.5);
        expect(child.x + child.width).toBeLessThanOrEqual(headerBox.x + headerBox.width + 0.5);
      }

      const badge = await page.locator('[data-app-version]').boundingBox();
      expect(intersects(box, badge), 'install button overlaps the version badge').toBe(false);
      const cards = page.locator('.game-card');
      for (let i = 0; i < (await cards.count()); i += 1) {
        const card = await cards.nth(i).boundingBox();
        if (!card) continue;
        expect(intersects(box, card), `install button overlaps game card #${i}`).toBe(false);
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);

      await button.click();
      await expect(button, 'hidden after the user answers').toBeHidden();
      expect(await page.evaluate(() => window.__installPrompted), 'prompt called once').toBe(1);
    });
  });
}

// App version footer: visible on every screen, tiny and non-interactive, and
// it must never sit on top of a dock action on narrow phones.
for (const width of [390, 320]) {
  test.describe(`version badge ${width}px`, () => {
    test.use({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });

    test('shows the package.json version and never intersects a dock button', async ({ page }) => {
      const intersects = (a, b) =>
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      const check = async (label) => {
        const badge = page.locator('[data-app-version]');
        await expect(badge, `${label}: version badge is visible`).toBeVisible();
        await expect(badge).toHaveText(/^v\d+\.\d+\.\d+$/);
        await expect(badge).toHaveText(`v${APP_VERSION}`);
        await page.waitForTimeout(450);
        const badgeBox = await badge.boundingBox();
        expect(badgeBox, `${label}: badge has a box`).not.toBeNull();
        for (const selector of ['.dock .btn', '.home-dock .btn']) {
          const buttons = page.locator(selector);
          const count = await buttons.count();
          for (let i = 0; i < count; i++) {
            const box = await buttons.nth(i).boundingBox();
            if (!box) continue;
            expect(intersects(badgeBox, box), `${label}: badge overlaps ${selector} #${i}`).toBe(false);
          }
        }
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${label}: horizontal overflow in px`).toBeLessThanOrEqual(0);
      };

      await page.goto(BASE, { waitUntil: 'networkidle' });
      // The Astro dev toolbar can cover a dock button at 320px in dev; it is
      // never part of the built app, so hide it before tapping through.
      await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });
      await check(`${width}-entry`);
      await page.getByRole('button', { name: 'Crear sala' }).click();
      await expect(page.getByPlaceholder('Tu nombre')).toBeVisible();
      await check(`${width}-name`);
    });
  });
}

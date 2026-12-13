// Phone layout check: no horizontal scroll, tap targets at least 44px.
// Read-only: it only opens the home screen and the join screen, so it never
// writes rooms or players. Point E2E_URL at any deployed build.
import { test, expect } from '@playwright/test';
import { phoneCheck, dockCheck } from './phone-check.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/impostor/';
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
    expect(inset.topbarPadTop, 'topbar padding includes the status bar').toBeGreaterThanOrEqual(44 + 0.6 * inset.rem);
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

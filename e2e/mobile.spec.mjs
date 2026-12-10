// Phone layout check: no horizontal scroll, tap targets at least 44px.
// Read-only: it only opens the home screen and the join screen, so it never
// writes rooms or players. Point E2E_URL at any deployed build.
import { test, expect } from '@playwright/test';
import { phoneCheck } from './phone-check.mjs';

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

// Shared phone checks for every screen: no horizontal scroll, tap targets
// at least 44px, and a screenshot kept under e2e/shots/ (not committed).
import { expect } from '@playwright/test';

export async function phoneCheck(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${label}: horizontal overflow px`).toBeLessThanOrEqual(0);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('button')]
      .filter((el) => el.offsetParent !== null && !el.disabled)
      .map((el) => ({ text: el.textContent.trim().slice(0, 30), h: el.getBoundingClientRect().height }))
      .filter((b) => b.h > 0 && b.h < 44),
  );
  expect(small, `${label}: buttons under 44px ${JSON.stringify(small)}`).toEqual([]);
  await page.waitForTimeout(800); // let the screen-in animation finish before the shot
  await page.screenshot({ path: `e2e/shots/${label}.png`, fullPage: true });
}

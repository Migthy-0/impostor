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

/**
 * The bottom dock is the thumb reach for the screen's main action: every button
 * in it must be fully inside the viewport WITHOUT scrolling, and the dock itself
 * must not be cut by the bottom edge (Ale's Pixel 9 report: the buttons were a
 * sliver under the fold). Measured at scroll position 0, before any scrolling.
 */
export async function dockCheck(page, label = 'dock') {
  // The screen slides in 8px while .screen-in runs; measure once it lands.
  await page.waitForTimeout(450);
  const shot = await page.evaluate(() => {
    const viewport = { w: window.innerWidth, h: window.innerHeight };
    const docks = [...document.querySelectorAll('.home-dock, .dock')];
    return {
      viewport,
      scrollY: window.scrollY,
      docks: docks.map((dock) => {
        const r = dock.getBoundingClientRect();
        const buttons = [...dock.querySelectorAll('.btn')]
          .filter((b) => b.offsetParent !== null)
          .map((b) => {
            const br = b.getBoundingClientRect();
            return {
              text: b.textContent.trim().slice(0, 24),
              top: Math.round(br.top),
              bottom: Math.round(br.bottom),
              left: Math.round(br.left),
              right: Math.round(br.right),
            };
          });
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), buttons };
      }),
    };
  });

  expect(shot.docks.length, `${label}: a dock is on screen`).toBeGreaterThan(0);
  expect(shot.scrollY, `${label}: measured before scrolling`).toBe(0);
  for (const dock of shot.docks) {
    expect(dock.buttons.length, `${label}: the dock has buttons`).toBeGreaterThan(0);
    const outside = dock.buttons.filter(
      (b) =>
        b.bottom > shot.viewport.h + 0.5 ||
        b.top < -0.5 ||
        b.right > shot.viewport.w + 0.5 ||
        b.left < -0.5,
    );
    expect(
      outside,
      `${label}: dock buttons outside the ${shot.viewport.w}x${shot.viewport.h} viewport ${JSON.stringify(outside)}`,
    ).toEqual([]);
    expect(
      dock.bottom,
      `${label}: dock cut by the bottom edge (dock bottom ${dock.bottom}, viewport ${shot.viewport.h})`,
    ).toBeLessThanOrEqual(shot.viewport.h + 0.5);
  }
}

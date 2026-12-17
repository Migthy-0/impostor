// Basta closing curtain (S2) in a real browser against the local dev server:
// the shutter must actually fall (the shake animation must not pin its
// transform to 0 during the drop) and reduced motion must hold the static
// «¡TIEMPO TERMINADO!» title legibly before routing to the result screen.
//
// Fully mocked through the shared in-memory fake Supabase backend: no request
// leaves the machine.
import { test, expect, chromium } from '@playwright/test';
import { createFakeSupabaseBackend, installSafeNetwork } from './support/fake-supabase.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/basta';
const ORIGIN = new URL(BASE).origin;
const CATEGORIES = ['nombre', 'apellido', 'lugar', 'fruto', 'animal', 'cosa'];
const TITLE = '¡TIEMPO TERMINADO!';

async function openBastaPlaying(browser, backend, blocked, reducedMotion = 'no-preference') {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion,
  });
  const guard = await installSafeNetwork(ctx, { backend, allowOrigin: ORIGIN });
  blocked.push(guard.blocked);
  // Keep the dev-only Vercel Analytics loader local so no external URL is hit.
  await ctx.route('https://va.vercel-scripts.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }),
  );
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });

  // Create the host room through the real UI, then start a one-player Basta
  // round in the fake backend and reload so the play screen mounts normally.
  await page.getByRole('button', { name: 'Crear sala' }).click();
  await page.getByPlaceholder('Tu nombre').fill('QaHost');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.locator('.lobby-screen')).toBeVisible({ timeout: 20_000 });
  const code = await page.evaluate(
    () => JSON.parse(localStorage.getItem('impostor:session') ?? '{}').roomCode,
  );
  expect(code, 'room code saved in the session').toBeTruthy();
  const room = backend.rooms.get(code);
  expect(room, 'fake backend has the room').toBeTruthy();
  room.state = 'playing';
  room.started_at = new Date().toISOString();
  room.config = {
    ...(room.config ?? {}),
    game: 'basta',
    basta_mode: 'trad',
    basta_letter: 'A',
    basta_categories: CATEGORIES,
    basta_rolled_at: new Date().toISOString(),
  };

  await page.reload({ waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });
  await expect(page.locator('.basta-play-screen')).toBeVisible({ timeout: 20_000 });
  return { ctx, page };
}

function translateY(transform) {
  if (!transform || transform === 'none') return 0;
  const match = /^matrix\(([^)]+)\)$/.exec(transform);
  expect(match, `unexpected transform «${transform}»`).toBeTruthy();
  return Number(match[1].split(',')[5]);
}

test('S2: the shutter actually falls before impact (early transform is above, late transform lands)', async () => {
  test.setTimeout(120_000);
  const backend = createFakeSupabaseBackend();
  const blocked = [];
  const browser = await chromium.launch();
  let ctx;
  try {
    const opened = await openBastaPlaying(browser, backend, blocked, 'no-preference');
    ctx = opened.ctx;
    const { page } = opened;

    await page.locator('.basta-finish-btn').click();
    await page.waitForSelector('.basta-curtain.is-closing', { state: 'visible', timeout: 15_000 });
    await page.waitForFunction(
      () => document.getAnimations().some((a) => a.animationName === 'basta-curtain-drop'),
      undefined,
      { timeout: 5_000 },
    );

    const frames = await page.evaluate(() => {
      const panel = document.querySelector('.basta-curtain-panel');
      const animations = document.getAnimations();
      for (const animation of animations) animation.pause();
      const at = (ms) => {
        for (const animation of animations) animation.currentTime = ms;
        return getComputedStyle(panel).transform;
      };
      return {
        names: animations.map((animation) => animation.animationName),
        early: at(80),
        late: at(1100),
      };
    });

    expect(frames.names).toContain('basta-curtain-drop');
    expect(frames.names).toContain('basta-curtain-shake');
    const earlyY = translateY(frames.early);
    const lateY = translateY(frames.late);
    expect(earlyY, `early drop transform ${frames.early} is still above the viewport`).toBeLessThan(-200);
    expect(Math.abs(lateY), `late drop transform ${frames.late} has landed`).toBeLessThanOrEqual(1);
  } finally {
    await ctx?.close();
    await browser.close();
  }
  expect(blocked.flat(), 'no external request ever left the page').toEqual([]);
});

test('S2: reduced motion shows the static title legibly before routing', async () => {
  test.setTimeout(120_000);
  const backend = createFakeSupabaseBackend();
  const blocked = [];
  const browser = await chromium.launch();
  let ctx;
  try {
    const opened = await openBastaPlaying(browser, backend, blocked, 'reduce');
    ctx = opened.ctx;
    const { page } = opened;

    await page.locator('.basta-finish-btn').click();
    await expect(page.getByRole('heading', { name: TITLE })).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.basta-curtain.is-closing')).toBeVisible();

    const panelTransform = await page.locator('.basta-curtain-panel').evaluate(
      (panel) => getComputedStyle(panel).transform,
    );
    expect(translateY(panelTransform), 'reduced motion stays static at its final position').toBe(0);

    // Hold the title long enough to read it instead of routing in a microtask.
    await page.waitForTimeout(300);
    await expect(page.getByRole('heading', { name: TITLE })).toBeVisible();
    await expect(page.locator('.basta-result-title')).toHaveCount(0);

    await expect(page.locator('.basta-result-title')).toHaveText('Fin de la partida', {
      timeout: 10_000,
    });
  } finally {
    await ctx?.close();
    await browser.close();
  }
  expect(blocked.flat(), 'no external request ever left the page').toEqual([]);
});

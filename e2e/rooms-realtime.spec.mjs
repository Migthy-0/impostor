// Open-rooms list latency against the in-memory fake Supabase backend: a room
// created on one phone must appear in another phone's list through realtime
// postgres_changes, without waiting for the 30 s fallback poll. No request
// leaves the machine.
import { test, expect, chromium } from '@playwright/test';
import { createFakeSupabaseBackend, installSafeNetwork } from './support/fake-supabase.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/impostor/';
const ORIGIN = new URL(BASE).origin;

async function newPage(browser, backend, blocked) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const guard = await installSafeNetwork(ctx, { backend, allowOrigin: ORIGIN });
  blocked.push(guard.blocked);
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });
  return { ctx, page };
}

test('a room created in the fake backend appears in a second page list without waiting for the poll', async () => {
  test.setTimeout(120_000);
  const backend = createFakeSupabaseBackend();
  const browser = await chromium.launch();
  const contexts = [];
  const blocked = [];
  try {
    const viewer = await newPage(browser, backend, blocked);
    contexts.push(viewer.ctx);
    await expect(viewer.page.getByRole('heading', { name: 'Nadie ha abierto sala todavía' })).toBeVisible({ timeout: 20_000 });
    // Wait until the viewer's realtime channel is actually joined before the
    // other phone creates the room.
    await expect.poll(() => {
      for (const conn of backend.connections) {
        for (const topic of conn.channels.keys()) {
          if (topic.includes('rooms-list')) return true;
        }
      }
      return false;
    }, { timeout: 10_000 }).toBe(true);

    const host = await newPage(browser, backend, blocked);
    contexts.push(host.ctx);
    await host.page.getByRole('button', { name: 'Crear sala' }).click();
    await host.page.getByPlaceholder('Tu nombre').fill('QaHost');
    await host.page.getByRole('button', { name: 'Continuar' }).click();
    await expect(host.page.getByRole('button', { name: 'Iniciar partida' })).toBeVisible({
      timeout: 20_000,
    });
    const code = await host.page.evaluate(
      () => JSON.parse(localStorage.getItem('impostor:session') ?? '{}').roomCode,
    );
    expect(backend.rooms.has(code), 'fake backend has the new room').toBe(true);

    // The empty room auto-saved the default config and the dock shows the theme.
    await expect(host.page.getByRole('button', { name: /Configurar/ })).toContainText(
      'Configurar · Personajes de Dragon Ball',
      { timeout: 20_000 },
    );

    // Realtime must deliver it far sooner than the 30 s fallback poll.
    await expect(
      viewer.page.getByRole('button', { name: /Entrar a la sala de QaHost/ }),
    ).toBeVisible({ timeout: 4_000 });

    // Deleting the room also reaches the other list through realtime.
    await host.page.getByRole('button', { name: 'Salir de la sala' }).first().click();
    await expect(viewer.page.getByRole('heading', { name: 'Nadie ha abierto sala todavía' })).toBeVisible({ timeout: 4_000 });
  } finally {
    for (const ctx of contexts) await ctx.close().catch(() => {});
    await browser.close();
  }
  expect(blocked.flat(), 'no external request ever left a phone').toEqual([]);
});

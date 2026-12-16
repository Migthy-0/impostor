// A name already taken in the room is refused on the name screen, the player
// picks another one in place (same room, no going back), and gets in. It
// creates ONE room; the host leaves at the end and that deletes the room.
//
// Fully mocked: the fake Supabase backend lives in this process and is shared
// by every browser context, so three "phones" join the same room like three
// real phones on one Supabase project. No request leaves the machine.
import { test, expect, chromium } from '@playwright/test';
import { phoneCheck } from './phone-check.mjs';
import { createFakeSupabaseBackend, installSafeNetwork } from './support/fake-supabase.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/impostor/';
const ORIGIN = new URL(BASE).origin;

async function newPlayer(browser, backend, blocked) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const guard = await installSafeNetwork(ctx, { backend, allowOrigin: ORIGIN });
  blocked.push(guard.blocked);
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  // Astro's dev toolbar is a bottom overlay that intercepts taps aimed at a
  // dock button (dev only, never in the built app): hide it.
  await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });
  return { ctx, page };
}

test('a taken name is refused and the player picks another one in place', async () => {
  test.setTimeout(120_000);
  const backend = createFakeSupabaseBackend();
  const browser = await chromium.launch();
  const all = [];
  const blocked = [];
  try {
    // Host creates the room (no code is shown anywhere anymore).
    const host = await newPlayer(browser, backend, blocked);
    all.push(host);
    await host.page.getByRole('button', { name: 'Crear sala' }).click();
    await host.page.getByPlaceholder('Tu nombre').fill('QaHost');
    await host.page.getByRole('button', { name: 'Continuar' }).click();
    await expect(host.page.getByRole('button', { name: 'Iniciar partida' })).toBeVisible({
      timeout: 20_000,
    });
    const code = await host.page.evaluate(
      () => JSON.parse(localStorage.getItem('impostor:session') ?? '{}').roomCode,
    );
    expect(code, 'internal room id kept in the session').toBeTruthy();
    expect(backend.rooms.has(code), 'mock backend has the room').toBe(true);

    // Second player enters by tapping the host's cartelera ticket (no code).
    const dos = await newPlayer(browser, backend, blocked);
    all.push(dos);
    await dos.page.getByRole('button', { name: /Entrar a la sala de QaHost/ }).click();
    await expect(dos.page.getByText('Entras a la sala de QaHost')).toBeVisible({ timeout: 20_000 });
    await dos.page.getByPlaceholder('Tu nombre').fill('QaDos');
    await dos.page.getByRole('button', { name: 'Continuar' }).click();
    await expect(dos.page.getByText('Esperando a que empiece la partida…')).toBeVisible({ timeout: 20_000 });
    await expect(dos.page.getByText('QaHost', { exact: true })).toBeVisible({ timeout: 20_000 });

    // Third player types the host's name with different case and spaces: the
    // name screen refuses it in place and keeps the same room.
    const tres = await newPlayer(browser, backend, blocked);
    all.push(tres);
    await tres.page.getByRole('button', { name: /Entrar a la sala de QaHost/ }).click();
    await expect(tres.page.getByText('Entras a la sala de QaHost')).toBeVisible({ timeout: 20_000 });
    await tres.page.getByPlaceholder('Tu nombre').fill('  qahost ');
    await tres.page.getByRole('button', { name: 'Continuar' }).click();
    await expect(tres.page.getByText('Ese nombre ya está en la sala. Elige otro.')).toBeVisible({
      timeout: 15_000,
    });
    await phoneCheck(tres.page, 'taken-name-join');

    // Same room, another name: gets in without going back to the cartelera.
    await tres.page.getByPlaceholder('Tu nombre').fill('QaTres');
    await tres.page.getByRole('button', { name: 'Continuar' }).click();
    await expect(tres.page.getByText('Esperando a que empiece la partida…')).toBeVisible({ timeout: 20_000 });
    await expect(tres.page.getByText('QaHost', { exact: true })).toBeVisible({ timeout: 20_000 });

    // The host's lobby follows along (realtime, shared mock backend).
    await expect(host.page.getByText('QaTres', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(host.page.getByText('QaDos', { exact: true })).toBeVisible({ timeout: 20_000 });

    // The default config landed when the lobby opened, so with 3 players the
    // one-tap primary action is already enabled.
    await expect(host.page.getByRole('button', { name: 'Iniciar partida' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
      { timeout: 20_000 },
    );
    await expect(host.page.getByRole('button', { name: /Configurar/ })).toContainText(
      'Configurar · Personajes de Dragon Ball',
    );

    // Host leaves: the room is deleted.
    await host.page.getByRole('button', { name: 'Salir de la sala' }).first().click();
    await expect(host.page.getByRole('button', { name: 'Crear sala' })).toBeVisible({
      timeout: 20_000,
    });
    expect(backend.rooms.size, 'the room is deleted').toBe(0);
    expect(backend.players.length, 'the players are gone with it').toBe(0);
  } finally {
    for (const p of all) await p.ctx.close();
    await browser.close();
  }

  expect(
    blocked.flat(),
    'no external request ever left a phone',
  ).toEqual([]);
});

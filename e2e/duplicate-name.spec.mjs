// A name already taken in the room is refused, the join screen offers another
// name on the spot (same room code), and the player gets in with it.
// It creates ONE room; the host leaves at the end.
import { test, expect, chromium } from '@playwright/test';
import { phoneCheck } from './phone-check.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/impostor/';

async function newPlayer(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  return { ctx, page };
}

test('a taken name is refused and the player picks another one in place', async () => {
  test.setTimeout(120_000);
  const browser = await chromium.launch();
  const all = [];
  try {
    const host = await newPlayer(browser);
    all.push(host);
    await host.page.getByRole('button', { name: 'Crear sala' }).click();
    await host.page.getByPlaceholder('Tu nombre').fill('QaHost');
    await host.page.getByRole('button', { name: 'Continuar' }).click();
    await expect(host.page.getByText('Comparte este código')).toBeVisible({ timeout: 20_000 });
    const code = await host.page.evaluate(() => JSON.parse(localStorage.getItem('impostor:session') ?? '{}').roomCode);

    // Second player with a different name gets in.
    const dos = await newPlayer(browser);
    all.push(dos);
    await dos.page.getByRole('button', { name: 'Unirme' }).click();
    await dos.page.getByPlaceholder('Tu nombre').fill('QaDos');
    await dos.page.getByRole('button', { name: 'Continuar' }).click();
    await dos.page.getByPlaceholder('CÓDIGO').fill(code);
    await dos.page.getByRole('button', { name: 'Entrar' }).click();
    await expect(dos.page.getByText('Ya estás dentro')).toBeVisible({ timeout: 20_000 });

    // Third player types the host's name in another case with spaces: refused.
    const tres = await newPlayer(browser);
    all.push(tres);
    await tres.page.getByRole('button', { name: 'Unirme' }).click();
    await tres.page.getByPlaceholder('Tu nombre').fill('  qahost ');
    await tres.page.getByRole('button', { name: 'Continuar' }).click();
    await tres.page.getByPlaceholder('CÓDIGO').fill(code);
    await tres.page.getByRole('button', { name: 'Entrar' }).click();
    await expect(tres.page.getByText('Ese nombre ya está en la sala. Elige otro.')).toBeVisible({ timeout: 15_000 });
    await expect(tres.page.getByPlaceholder('Otro nombre')).toBeVisible();
    await phoneCheck(tres.page, 'taken-name-join');

    // Same code, another name: gets in without going back.
    await tres.page.getByPlaceholder('Otro nombre').fill('QaTres');
    await tres.page.getByRole('button', { name: 'Entrar con otro nombre' }).click();
    await expect(tres.page.getByText('Ya estás dentro')).toBeVisible({ timeout: 20_000 });
    await expect(host.page.getByText('QaTres', { exact: true })).toBeVisible({ timeout: 20_000 });

    // Host leaves: the room is deleted.
    await host.page.getByRole('button', { name: 'Salir' }).first().click();
    await expect(host.page.getByRole('button', { name: 'Crear sala' })).toBeVisible({ timeout: 20_000 });
  } finally {
    for (const p of all) await p.ctx.close();
    await browser.close();
  }
});

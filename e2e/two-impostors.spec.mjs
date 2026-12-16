// Five phones, two impostors, all against the in-memory fake Supabase backend.
// The cards show both impostors and each one sees the other's name; the host
// reveals once at the end and every phone shows both impostors and the word.
// It creates ONE room and the host leaves at the end. No request leaves the machine.
import { test, expect, chromium } from '@playwright/test';
import { phoneCheck } from './phone-check.mjs';
import { createFakeSupabaseBackend, installSafeNetwork } from './support/fake-supabase.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/impostor/';
const ORIGIN = new URL(BASE).origin;
const NAMES = ['QaHost', 'QaDos', 'QaTres', 'QaCuatro', 'QaCinco'];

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
  await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });
  return { ctx, page };
}

test('five phones, two impostors: one host reveal shows both impostors and the word', async () => {
  test.setTimeout(420_000);
  const backend = createFakeSupabaseBackend();
  const browser = await chromium.launch();
  const players = [];
  const blocked = [];
  try {
    const host = await newPlayer(browser, backend, blocked);
    players.push(host);
    await host.page.getByRole('button', { name: 'Crear sala' }).click();
    await host.page.getByPlaceholder('Tu nombre').fill(NAMES[0]);
    await host.page.getByRole('button', { name: 'Continuar' }).click();
    await expect(host.page.getByRole('button', { name: 'Iniciar partida' })).toBeVisible({
      timeout: 20_000,
    });
    const code = await host.page.evaluate(
      () => JSON.parse(localStorage.getItem('impostor:session') ?? '{}').roomCode,
    );
    expect(code, 'internal room id from session').toBeTruthy();
    expect(backend.rooms.has(code), 'fake backend has the room').toBe(true);

    for (const name of NAMES.slice(1)) {
      const p = await newPlayer(browser, backend, blocked);
      players.push(p);
      const ticket = p.page.getByRole('button', { name: new RegExp(`Entrar a la sala de ${NAMES[0]}`) });
      await expect(ticket).toBeVisible({ timeout: 20_000 });
      await ticket.click();
      await expect(p.page.getByText(`Entras a la sala de ${NAMES[0]}`)).toBeVisible({ timeout: 20_000 });
      await p.page.getByPlaceholder('Tu nombre').fill(name);
      await p.page.getByRole('button', { name: 'Continuar' }).click();
      await expect(p.page.getByText('Esperando a que empiece la partida…')).toBeVisible({ timeout: 20_000 });
    }

    // Config-then-start path: host opens Configurar, changes impostors + theme
    // and starts directly from the config primary (no save-and-return trip).
    await expect(host.page.getByText(NAMES[4], { exact: true })).toBeVisible({ timeout: 20_000 });
    await host.page.getByRole('button', { name: /Configurar/ }).click();
    await expect(host.page.getByPlaceholder('Personajes de Dragon Ball')).toBeVisible();
    await expect(host.page.getByRole('button', { name: 'Iniciar partida' })).toBeVisible();
    await host.page.getByRole('button', { name: 'Más impostores' }).click();
    await expect(host.page.locator('#imp-gauge')).toHaveText('2');
    await expect(host.page.locator('#imp-stub-num')).toHaveText('2');
    await host.page.getByPlaceholder('Personajes de Dragon Ball').fill('Personajes de prueba');
    const configStart = host.page.getByRole('button', { name: 'Iniciar partida' });
    await expect(configStart).not.toHaveAttribute('aria-disabled', 'true', { timeout: 20_000 });
    await phoneCheck(host.page, 'config-host-dock');
    await configStart.click();

    // Cards: everybody reveals to find the two impostors.
    for (const p of players) {
      await expect(p.page.getByRole('button', { name: 'Toca para revelar tu carta' })).toBeVisible({
        timeout: 40_000,
      });
    }
    const impostors = [];
    let crewWord = '';
    for (let i = 0; i < players.length; i++) {
      await players[i].page.getByRole('button', { name: 'Toca para revelar tu carta' }).click();
      if (await players[i].page.getByText('IMPOSTOR', { exact: true }).isVisible()) {
        impostors.push(i);
        // Each impostor sees the other impostor's name, and only that.
        await expect(players[i].page.getByText(/Compañero: /)).toBeVisible();
        if (impostors.length === 1) await phoneCheck(players[i].page, 'impostor-card');
      } else if (!crewWord) {
        crewWord = (await players[i].page.locator('.card .word').textContent()).trim();
      }
      await players[i].page.locator('.card').click({ position: { x: 12, y: 12 } });
    }
    expect(impostors, 'exactly two impostors').toHaveLength(2);
    expect(crewWord, 'crew secret word captured from the card').toBeTruthy();
    const [a, b] = impostors;

    // Host taps reveal once; every phone shows both impostor names and the word.
    await expect(host.page.getByRole('button', { name: 'Revelar impostor' })).toBeVisible();
    await expect(players[1].page.getByText('El impostor se revela pronto')).toBeVisible();
    await host.page.getByRole('button', { name: 'Revelar impostor' }).click();
    for (const p of players) {
      await expect(p.page.getByText('El impostor era…')).toBeVisible({ timeout: 30_000 });
      await expect(p.page.getByText(NAMES[a], { exact: true })).toBeVisible();
      await expect(p.page.getByText(NAMES[b], { exact: true })).toBeVisible();
      await expect(p.page.getByText('La palabra era')).toBeVisible();
      await expect(p.page.getByText(crewWord, { exact: true })).toBeVisible();
      await expect(p.page.getByText('Votos recibidos')).toHaveCount(0);
    }
    await phoneCheck(host.page, 'two-imp-result-host');
    await phoneCheck(players[1].page, 'two-imp-result-player');
    await expect(players[1].page.getByText('Esperando la siguiente ronda…')).toBeVisible();

    // Host leaves: the room is deleted.
    await host.page.getByRole('button', { name: 'Salir de la sala' }).first().click();
    await expect(host.page.getByRole('button', { name: 'Crear sala' })).toBeVisible({ timeout: 20_000 });
  } finally {
    for (const p of players) await p.ctx.close();
    await browser.close();
  }

  expect(blocked.flat(), 'no external request ever left a phone').toEqual([]);
});

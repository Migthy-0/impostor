// Full game against the in-memory fake Supabase backend with four browsers.
// It creates ONE room, plays the IRL-voting flow: the host reveals the
// impostor with one tap and every phone goes to the result screen with the
// impostor(s) and secret word. The host leaves at the end, which deletes that
// room. No request leaves the machine.
import { test, expect, chromium } from '@playwright/test';
import { phoneCheck } from './phone-check.mjs';
import { createFakeSupabaseBackend, installSafeNetwork } from './support/fake-supabase.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/impostor/';
const ORIGIN = new URL(BASE).origin;
const NAMES = ['QaHost', 'QaDos', 'QaTres', 'QaCuatro'];
const WIDTHS = [360, 390, 412];

/** Every in-game screen must fit 360/390/412 phones without horizontal scroll. */
async function fitsWidths(page, label) {
  const original = page.viewportSize() ?? { width: 390, height: 844 };
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${label} @${width}px: horizontal overflow px`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize(original);
}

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
  // Astro's dev toolbar is a bottom overlay in dev only: hide it.
  await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });
  return { ctx, page };
}

test('four phones: IRL vote, host reveals in one tap and every phone shows the result', async () => {
  test.setTimeout(300_000);
  const backend = createFakeSupabaseBackend();
  const browser = await chromium.launch();
  const players = [];
  const blocked = [];
  try {
    // Host creates the room (the old code entry is gone; joiners use the ticket).
    const host = await newPlayer(browser, backend, blocked);
    players.push(host);
    await host.page.getByRole('button', { name: 'Crear sala' }).click();
    await host.page.getByPlaceholder('Tu nombre').fill(NAMES[0]);
    await host.page.getByRole('button', { name: 'Continuar' }).click();
    await expect(host.page.getByRole('button', { name: 'Iniciar partida' })).toBeVisible({
      timeout: 20_000,
    });
    await phoneCheck(host.page, 'impostor-lobby-not-ready');
    await fitsWidths(host.page, 'lobby-host-not-ready');
    const code = await host.page.evaluate(
      () => JSON.parse(localStorage.getItem('impostor:session') ?? '{}').roomCode,
    );
    expect(code, 'internal room id from session').toBeTruthy();
    expect(backend.rooms.has(code), 'fake backend has the room').toBe(true);

    // Three others join by tapping the host's cartelera ticket (no code entry).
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

    // Host configures the theme, saves back to the lobby with Iniciar enabled,
    // then starts the round from the lobby.
    await expect(host.page.getByText(NAMES[3], { exact: true })).toBeVisible({ timeout: 20_000 });
    await host.page.getByRole('button', { name: 'Configurar', exact: true }).click();
    await expect(host.page.getByRole('button', { name: 'Guardar y volver' })).toBeVisible();
    await expect(host.page.getByLabel('Tiempo para votar en segundos')).toHaveCount(0);
    await host.page.getByPlaceholder('Personajes de Dragon Ball').fill('Personajes de prueba');
    await phoneCheck(host.page, 'config-host');
    await host.page.getByRole('button', { name: 'Guardar y volver' }).click();
    await expect(host.page.getByRole('button', { name: 'Iniciar partida' })).toBeVisible({ timeout: 20_000 });
    await expect(host.page.getByRole('button', { name: 'Iniciar partida' })).not.toHaveAttribute('aria-disabled', 'true');
    await phoneCheck(host.page, 'impostor-lobby-ready');
    await fitsWidths(host.page, 'lobby-host-ready');
    await host.page.getByRole('button', { name: 'Iniciar partida' }).click();

    // Reparto (countdown) and every following screen must fit the three phone widths.
    await expect(host.page.locator('.countdown-screen')).toBeVisible({ timeout: 20_000 });
    await fitsWidths(host.page, 'reparto-host');

    // Everybody gets a face-down card.
    for (const p of players) {
      await expect(p.page.getByRole('button', { name: 'Toca para revelar tu carta' })).toBeVisible({
        timeout: 40_000,
      });
    }
    await fitsWidths(players[0].page, 'carta-player');

    // Host sees the reveal action; guests see only the calm hint.
    await expect(host.page.getByRole('button', { name: 'Revelar impostor' })).toBeVisible();
    await expect(players[1].page.getByText('El impostor se revela pronto')).toBeVisible();
    await expect(players[1].page.getByRole('button', { name: 'Revelar impostor' })).toHaveCount(0);
    await phoneCheck(host.page, 'card-host-reveal');

    // A late player cannot enter the running game: the cartelera ticket is locked.
    const late = await newPlayer(browser, backend, blocked);
    players.push(late);
    const locked = late.page.getByRole('button', {
      name: new RegExp(`Sala de ${NAMES[0]}.*no se puede entrar`),
    });
    await expect(locked).toBeVisible({ timeout: 20_000 });
    await expect(locked).toHaveAttribute('aria-disabled', 'true');
    await expect(locked).toContainText('Jugando');
    const table = players.slice(0, 4);

    // Each player reveals their card to find the impostor (the one who sees IMPOSTOR).
    let impostor = -1;
    let crewWord = '';
    for (let i = 0; i < table.length; i++) {
      await table[i].page.getByRole('button', { name: 'Toca para revelar tu carta' }).click();
      if (await table[i].page.getByText('IMPOSTOR', { exact: true }).isVisible()) {
        impostor = i;
      } else if (!crewWord) {
        crewWord = (await table[i].page.locator('.card .word').textContent()).trim();
      }
      await table[i].page.locator('.card').click({ position: { x: 12, y: 12 } });
    }
    expect(impostor, 'exactly one player is the impostor').toBeGreaterThanOrEqual(0);
    expect(crewWord, 'crew secret word captured from the card').toBeTruthy();

    // One tap on «Revelar impostor»: no confirm step, everyone lands on the result.
    await host.page.getByRole('button', { name: 'Revelar impostor' }).click();
    for (const p of table) {
      await expect(p.page.getByText('El impostor era…')).toBeVisible({ timeout: 30_000 });
      await expect(p.page.getByText(NAMES[impostor], { exact: true })).toBeVisible();
      await expect(p.page.getByText('La palabra era')).toBeVisible();
      await expect(p.page.getByText(crewWord, { exact: true })).toBeVisible();
      await expect(p.page.getByText('Votos recibidos')).toHaveCount(0);
      await expect(p.page.getByText(/votar/i)).toHaveCount(0);
    }
    await fitsWidths(table[0].page, 'resultado-host');
    await phoneCheck(table[0].page, 'result-host');
    await phoneCheck(table[1].page, 'result-player');

    // Host plays another round: everybody goes back to the lobby together.
    await table[0].page.getByRole('button', { name: /Jugar otra ronda/ }).click();
    await expect(table[0].page.getByRole('button', { name: 'Iniciar partida' })).toBeVisible({ timeout: 30_000 });
    for (const p of table.slice(1)) {
      await expect(p.page.getByText('Esperando a que empiece la partida…')).toBeVisible({ timeout: 30_000 });
    }

    // Host leaves: the room is deleted, so every phone is sent home.
    await host.page.getByRole('button', { name: 'Salir de la sala' }).first().click();
    await expect(host.page.getByRole('button', { name: 'Crear sala' })).toBeVisible({ timeout: 20_000 });
    for (const p of players.slice(1, 4)) {
      await expect(p.page.getByRole('heading', { name: 'Sala cerrada' })).toBeVisible({ timeout: 30_000 });
      await p.page.getByRole('button', { name: 'Volver al inicio' }).click();
      await expect(p.page.getByRole('button', { name: 'Crear sala' })).toBeVisible({ timeout: 30_000 });
    }
  } finally {
    for (const p of players) await p.ctx.close();
    await browser.close();
  }

  expect(blocked.flat(), 'no external request ever left a phone').toEqual([]);
});

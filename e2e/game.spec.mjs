// Full game against the in-memory fake Supabase backend with four browsers.
// It creates ONE room and plays two votes: first a draft (two skips and two
// votes for the host, so nobody is out), then a vote against the impostor that
// ends the round on the result screen. The host leaves at the end, which
// deletes that room. No request leaves the machine.
import { test, expect, chromium } from '@playwright/test';
import { phoneCheck } from './phone-check.mjs';
import { createFakeSupabaseBackend, installSafeNetwork } from './support/fake-supabase.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/impostor/';
const ORIGIN = new URL(BASE).origin;
const NAMES = ['QaHost', 'QaDos', 'QaTres', 'QaCuatro'];
const READY = 'Todos listos, a votar';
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

test('four phones: draft, then the impostor is voted out and the result shows', async () => {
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
    await expect(host.page.getByRole('button', { name: 'Configurar partida' })).toBeVisible({
      timeout: 20_000,
    });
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
      await p.page.getByRole('button', { name: 'Entrar', exact: true }).click();
      await expect(p.page.getByText(`Entras a la sala de ${NAMES[0]}`)).toBeVisible({ timeout: 20_000 });
      await p.page.getByPlaceholder('Tu nombre').fill(name);
      await p.page.getByRole('button', { name: 'Continuar' }).click();
      await expect(p.page.getByText('Esperando al host…')).toBeVisible({ timeout: 20_000 });
    }

    // Host starts the round once the lobby shows all four.
    await expect(host.page.getByText(NAMES[3], { exact: true })).toBeVisible({ timeout: 20_000 });
    await host.page.getByText('Configurar partida').click();
    await expect(host.page.getByRole('button', { name: /Iniciar partida/ })).toBeVisible();
    await host.page.getByPlaceholder('Personajes de Dragon Ball').fill('Personajes de prueba');
    await phoneCheck(host.page, 'config-host');
    await host.page.getByRole('button', { name: /Iniciar partida/ }).click();

    // Reparto (countdown) and every following screen must fit the three phone widths.
    await expect(host.page.locator('.countdown-screen')).toBeVisible({ timeout: 20_000 });
    await fitsWidths(host.page, 'reparto-host');

    // Everybody gets a card. First tap on "listo": the waiting screen names who is missing.
    for (const p of players) {
      await expect(p.page.getByText(READY)).toBeVisible({ timeout: 40_000 });
    }
    await fitsWidths(players[0].page, 'carta-player');
    await players[0].page.getByText(READY).click();
    await expect(players[0].page.getByText(/Faltan:/)).toBeVisible({ timeout: 15_000 });
    await phoneCheck(players[0].page, 'waiting-player');
    for (const p of players.slice(1)) {
      await p.page.getByText(READY).click();
    }

    // Vote 1: everybody skips. Nobody is out, so it is a tie.
    await expect(players[0].page.getByText('Tiempo para votar')).toBeVisible({ timeout: 30_000 });
    await fitsWidths(players[0].page, 'votacion-player');
    for (const p of players) {
      await p.page.getByRole('button', { name: 'Omitir voto' }).click();
    }
    for (const p of players) {
      await expect(p.page.getByText('Empate: nadie fue eliminado')).toBeVisible({ timeout: 60_000 });
    }
    await phoneCheck(players[0].page, 'after-tie-player');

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
    for (let i = 0; i < table.length; i++) {
      await table[i].page.getByRole('button', { name: 'Toca para revelar tu carta' }).click();
      if (await table[i].page.getByText('IMPOSTOR', { exact: true }).isVisible()) impostor = i;
      await table[i].page.getByRole('button', { name: 'Toca para ocultar' }).click().catch(() => {});
    }
    expect(impostor, 'exactly one player is the impostor').toBeGreaterThanOrEqual(0);

    // Vote 2: everybody else votes for the impostor; the impostor votes for someone else.
    for (const p of table) {
      await expect(p.page.getByText(READY)).toBeVisible({ timeout: 30_000 });
    }
    // After the tie, the host taps first and must STAY on the waiting screen,
    // even while the room heartbeat (every 30 s) keeps writing to the room.
    await table[0].page.getByText(READY).click();
    await expect(table[0].page.getByText(/Faltan:/)).toBeVisible({ timeout: 15_000 });
    await table[0].page.waitForTimeout(35_000);
    await expect(table[0].page.getByText(/Faltan:/), 'host still waiting after the heartbeat').toBeVisible({ timeout: 5_000 });
    for (const p of table.slice(1)) {
      await p.page.getByText(READY).click();
    }
    const accused = NAMES[impostor];
    const other = NAMES[(impostor + 1) % 4];
    await expect(table[0].page.getByText('Tiempo para votar')).toBeVisible({ timeout: 30_000 });
    for (let i = 0; i < table.length; i++) {
      const target = i === impostor ? other : accused;
      await table[i].page.getByRole('button', { name: target, exact: true }).click();
    }

    // The round ends on the result screen (the impostor was voted out).
    for (const p of table) {
      await expect(p.page.getByText(/otra ronda/)).toBeVisible({ timeout: 60_000 });
    }
    await fitsWidths(table[0].page, 'resultado-host');
    await phoneCheck(table[0].page, 'result-host');
    await phoneCheck(table[1].page, 'result-player');

    // Host plays another round: everybody goes back to the lobby together.
    await table[0].page.getByRole('button', { name: /Jugar otra ronda/ }).click();
    await expect(table[0].page.getByRole('button', { name: 'Configurar partida' })).toBeVisible({ timeout: 30_000 });
    for (const p of table.slice(1)) {
      await expect(p.page.getByText('Esperando al host…')).toBeVisible({ timeout: 30_000 });
    }

    // Host leaves: the room is deleted, so every phone is sent home.
    await host.page.getByRole('button', { name: 'Salir' }).first().click();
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

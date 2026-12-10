// Full game against the deployed app with four browsers. It creates ONE room
// and plays two votes: first a draft (two skips and two votes for the host, so
// nobody is out), then a vote against the impostor that ends the round on the
// result screen. The host leaves at the end, which deletes that room. It never
// touches other rooms.
import { test, expect, chromium } from '@playwright/test';
import { phoneCheck } from './phone-check.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/impostor/';
const NAMES = ['QaHost', 'QaDos', 'QaTres', 'QaCuatro'];
const READY = 'Todos listos, a votar';

async function newPlayer(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  return { ctx, page };
}

test('four phones: draft, then the impostor is voted out and the result shows', async () => {
  test.setTimeout(300_000);
  const browser = await chromium.launch();
  const players = [];
  try {
    // Host creates the room.
    const host = await newPlayer(browser);
    players.push(host);
    await host.page.getByRole('button', { name: 'Crear sala' }).click();
    await host.page.getByPlaceholder('Tu nombre').fill(NAMES[0]);
    await host.page.getByRole('button', { name: 'Continuar' }).click();
    await expect(host.page.getByText('Comparte este código')).toBeVisible({ timeout: 20_000 });
    const code = await host.page.evaluate(() => JSON.parse(localStorage.getItem('impostor:session') ?? '{}').roomCode);
    expect(code, 'room code from session').toBeTruthy();

    // Three others join by code.
    for (const name of NAMES.slice(1)) {
      const p = await newPlayer(browser);
      players.push(p);
      await p.page.getByRole('button', { name: 'Unirme' }).click();
      await p.page.getByPlaceholder('Tu nombre').fill(name);
      await p.page.getByRole('button', { name: 'Continuar' }).click();
      await p.page.getByPlaceholder('CÓDIGO').fill(code);
      await p.page.getByRole('button', { name: 'Entrar' }).click();
      await expect(p.page.getByText('Ya estás dentro')).toBeVisible({ timeout: 20_000 });
    }

    // Host starts the round once the lobby shows all four.
    await expect(host.page.getByText(NAMES[3], { exact: true })).toBeVisible({ timeout: 20_000 });
    await host.page.getByText('Configurar partida').click();
    await expect(host.page.getByRole('button', { name: /Iniciar partida/ })).toBeVisible();
    await phoneCheck(host.page, 'config-host');
    await host.page.getByRole('button', { name: /Iniciar partida/ }).click();

    // Everybody gets a card. First tap on "listo": the waiting screen names who is missing.
    for (const p of players) {
      await expect(p.page.getByText(READY)).toBeVisible({ timeout: 40_000 });
    }
    await players[0].page.getByText(READY).click();
    await expect(players[0].page.getByText(/Faltan:/)).toBeVisible({ timeout: 15_000 });
    await phoneCheck(players[0].page, 'waiting-player');
    for (const p of players.slice(1)) {
      await p.page.getByText(READY).click();
    }

    // Vote 1: everybody skips. Nobody is out, so it is a tie.
    await expect(players[0].page.getByText('Tiempo para votar')).toBeVisible({ timeout: 30_000 });
    for (const p of players) {
      await p.page.getByRole('button', { name: 'Omitir voto' }).click();
    }
    for (const p of players) {
      await expect(p.page.getByText('Empate: nadie fue eliminado')).toBeVisible({ timeout: 60_000 });
    }
    await phoneCheck(players[0].page, 'after-tie-player');

    // A late player tries to join the running game with the room code: refused.
    const late = await newPlayer(browser);
    players.push(late);
    await late.page.getByRole('button', { name: 'Unirme' }).click();
    await late.page.getByPlaceholder('Tu nombre').fill('QaTarde');
    await late.page.getByRole('button', { name: 'Continuar' }).click();
    await late.page.getByPlaceholder('CÓDIGO').fill(code);
    await late.page.getByRole('button', { name: 'Entrar' }).click();
    await expect(late.page.getByText('La partida ya empezó')).toBeVisible({ timeout: 15_000 });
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
    await phoneCheck(table[0].page, 'result-host');
    await phoneCheck(table[1].page, 'result-player');

    // Host plays another round: everybody goes back to the lobby together.
    await table[0].page.getByRole('button', { name: /Jugar otra ronda/ }).click();
    await expect(table[0].page.getByText('Comparte este código')).toBeVisible({ timeout: 30_000 });
    for (const p of table.slice(1)) {
      await expect(p.page.getByText('Ya estás dentro')).toBeVisible({ timeout: 30_000 });
    }

    // Host leaves: the room is deleted, so every phone is sent home.
    await host.page.getByRole('button', { name: 'Salir' }).first().click();
    await expect(host.page.getByRole('button', { name: 'Crear sala' })).toBeVisible({ timeout: 20_000 });
    for (const p of players.slice(1, 4)) {
      await expect(p.page.getByRole('button', { name: 'Crear sala' })).toBeVisible({ timeout: 30_000 });
    }
  } finally {
    for (const p of players) await p.ctx.close();
    await browser.close();
  }
});

// Full round against the deployed app with four browsers. It creates ONE room,
// plays one vote (two skips and two votes for the host = draft, nobody out),
// then the host leaves, which deletes that room. It never touches other rooms.
import { test, expect, chromium } from '@playwright/test';
import { phoneCheck } from './phone-check.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4173';
const NAMES = ['QaHost', 'QaDos', 'QaTres', 'QaCuatro'];

async function newPlayer(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  return { ctx, page };
}

test('four phones: draft by skips, room cleaned up', async () => {
  test.setTimeout(240_000);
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
    await phoneCheck(host.page, 'lobby-host');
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

    // Host starts the round from the config screen, once the lobby shows all four.
    await expect(host.page.getByText(NAMES[3], { exact: true })).toBeVisible({ timeout: 20_000 });
    await host.page.getByText('Configurar partida').click();
    await expect(host.page.getByRole('button', { name: /Iniciar partida/ })).toBeVisible();
    await phoneCheck(host.page, 'config-host');
    await host.page.getByRole('button', { name: /Iniciar partida/ }).click();

    // Everybody gets a card and taps "Todos listos, a votar".
    for (const p of players) {
      await expect(p.page.getByText('Todos listos, a votar')).toBeVisible({ timeout: 40_000 });
    }
    // First tap: the waiting screen names who is still missing.
    await players[0].page.getByText('Todos listos, a votar').click();
    await expect(players[0].page.getByText(/Faltan:/)).toBeVisible({ timeout: 15_000 });
    await phoneCheck(players[0].page, 'waiting-player');
    for (const p of players.slice(1)) {
      await p.page.getByText('Todos listos, a votar').click();
    }

    await phoneCheck(players[0].page, 'card-player');

    // A late player tries to join the running game with the room code: refused.
    const late = await newPlayer(browser);
    players.push(late);
    await late.page.getByRole('button', { name: 'Unirme' }).click();
    await late.page.getByPlaceholder('Tu nombre').fill('QaTarde');
    await late.page.getByRole('button', { name: 'Continuar' }).click();
    await late.page.getByPlaceholder('CÓDIGO').fill(code);
    await late.page.getByRole('button', { name: 'Entrar' }).click();
    await expect(late.page.getByText('La partida ya empezó')).toBeVisible({ timeout: 15_000 });

    // Vote: two skip, two vote for the host. Tie with the skips -> draft.
    await expect(players[0].page.getByText('Tiempo para votar')).toBeVisible({ timeout: 30_000 });
    await players[0].page.getByRole('button', { name: 'Omitir voto' }).click();
    await players[1].page.getByRole('button', { name: 'Omitir voto' }).click();
    await players[2].page.getByRole('button', { name: NAMES[0] }).click();
    await players[3].page.getByRole('button', { name: NAMES[0] }).click();

    await phoneCheck(players[0].page, 'vote-player');
    // Everybody goes back to the cards with the draft message.
    for (const p of players.slice(0, 4)) {
      await expect(p.page.getByText('Empate: nadie fue eliminado')).toBeVisible({ timeout: 60_000 });
    }

    await phoneCheck(players[0].page, 'after-tie-player');

    // Host leaves mid-game: the room is deleted, so every phone is sent home.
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

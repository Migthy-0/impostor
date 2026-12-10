// Five phones, two impostors. One impostor is voted out: the game goes on,
// the host picks "Otra votación", and the second vote removes the other impostor,
// which ends the round. It creates ONE room and the host leaves at the end.
import { test, expect, chromium } from '@playwright/test';
import { phoneCheck } from './phone-check.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/impostor/';
const NAMES = ['QaHost', 'QaDos', 'QaTres', 'QaCuatro', 'QaCinco'];
const READY = 'Todos listos, a votar';

async function newPlayer(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  return { ctx, page };
}

for (const choice of ['Otra votación', 'Volver a las cartas']) test(`five phones, two impostors, host picks "${choice}"`, async () => {
  test.setTimeout(420_000);
  const browser = await chromium.launch();
  const players = [];
  try {
    const host = await newPlayer(browser);
    players.push(host);
    await host.page.getByRole('button', { name: 'Crear sala' }).click();
    await host.page.getByPlaceholder('Tu nombre').fill(NAMES[0]);
    await host.page.getByRole('button', { name: 'Continuar' }).click();
    await expect(host.page.getByText('Comparte este código')).toBeVisible({ timeout: 20_000 });
    const code = await host.page.evaluate(() => JSON.parse(localStorage.getItem('impostor:session') ?? '{}').roomCode);
    expect(code).toBeTruthy();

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

    // Two impostors.
    await expect(host.page.getByText(NAMES[4], { exact: true })).toBeVisible({ timeout: 20_000 });
    await host.page.getByText('Configurar partida').click();
    await host.page.getByRole('button', { name: 'Más impostores' }).click();
    await expect(host.page.getByText('2', { exact: true })).toBeVisible();
    await host.page.getByRole('button', { name: /Iniciar partida/ }).click();

    // Cards: everybody reveals to find the two impostors.
    for (const p of players) {
      await expect(p.page.getByText(READY)).toBeVisible({ timeout: 40_000 });
    }
    const impostors = [];
    for (let i = 0; i < players.length; i++) {
      await players[i].page.getByRole('button', { name: 'Toca para revelar tu carta' }).click();
      if (await players[i].page.getByText('IMPOSTOR', { exact: true }).isVisible()) {
        impostors.push(i);
        // Each impostor sees the other impostor's name, and only that.
        await expect(players[i].page.getByText(/Compañero: /)).toBeVisible();
        if (impostors.length === 1) await phoneCheck(players[i].page, 'impostor-card');
      }
      await players[i].page.getByRole('button', { name: 'Toca para ocultar' }).click().catch(() => {});
    }
    expect(impostors, 'exactly two impostors').toHaveLength(2);
    const [a, b] = impostors;

    // Vote 1: everybody votes for impostor A; A votes for someone else.
    for (const p of players) await p.page.getByText(READY).click();
    await expect(players[0].page.getByText('Tiempo para votar')).toBeVisible({ timeout: 30_000 });
    const aVote = (a + 1) % 5;
    for (let i = 0; i < players.length; i++) {
      const target = i === a ? NAMES[aVote] : NAMES[a];
      await players[i].page.getByRole('button', { name: target, exact: true }).click();
    }

    // Game goes on: the host sees both choices, the others wait for the host.
    await expect(host.page.getByRole('button', { name: choice })).toBeVisible({ timeout: 60_000 });
    await phoneCheck(host.page, 'two-imp-eliminated-host');
    await expect(players[1].page.getByText('Esperando al host…')).toBeVisible({ timeout: 30_000 });

    // Host picks another vote: everybody back to the cards.
    await host.page.getByRole('button', { name: choice }).click();
    const alive = players.filter((_, i) => i !== a);
    const aliveIdx = [0, 1, 2, 3, 4].filter((i) => i !== a);
    for (const i of aliveIdx) {
      await expect(players[i].page.getByText(READY)).toBeVisible({ timeout: 30_000 });
    }

    // Vote 2: the alive players vote for impostor B; B votes for another alive player.
    for (const i of aliveIdx) await players[i].page.getByText(READY).click();
    await expect(players[aliveIdx[0]].page.getByText('Tiempo para votar')).toBeVisible({ timeout: 30_000 });
    const bVote = aliveIdx.find((i) => i !== b);
    for (const i of aliveIdx) {
      const target = i === b ? NAMES[bVote] : NAMES[b];
      await players[i].page.getByRole('button', { name: target, exact: true }).click();
    }

    // Both impostors are out: the crew wins and the result shows for the alive players.
    for (const i of aliveIdx) {
      await expect(players[i].page.getByText(/otra ronda/)).toBeVisible({ timeout: 60_000 });
    }
    await phoneCheck(players[aliveIdx[0]].page, 'two-imp-result-alive');
    void alive;

    // Host leaves: the room is deleted.
    await host.page.getByRole('button', { name: 'Salir' }).first().click();
    await expect(host.page.getByRole('button', { name: 'Crear sala' })).toBeVisible({ timeout: 20_000 });
  } finally {
    for (const p of players) await p.ctx.close();
    await browser.close();
  }
});

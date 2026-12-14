// Subasta, after a real room game: the end screen's main button must send
// EVERYONE back to the same room (lobby, same players) instead of dropping the
// host on the home page and deleting the room (Ale's report: «cuando se terminó
// el juego, y di clic en volver te mandó directo a la página inicial, no debería
// ser así, debería enviarte a la sala junto con todos los players»).
//
// It creates ONE throwaway room with two browsers and deletes it at the end
// (the code it used is printed on the console). No other room is touched.
// The AI is not called: the test writes the tiny 2-item catalog into the room
// row (the same PATCH the app's own saveRemote/catalog write performs) and then
// plays the whole game through the UI, so the end state is produced by the app.
import { test, expect, chromium } from '@playwright/test';
import { phoneCheck } from './phone-check.mjs';

const BASE = process.env.E2E_URL ?? 'http://localhost:4321/subasta';
const HOST = 'QaHost';
const GUEST = 'QaDos';
const CATALOG = [
  { name: 'QaUno', note: 'Ítem de prueba uno.', tier: 'popular' },
  { name: 'QaDos', note: 'Ítem de prueba dos.', tier: 'medio' },
];

async function newPlayer(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  // Astro's dev toolbar is a bottom overlay that intercepts taps aimed at a
  // dock button (only in dev, never in the built app): hide it. It is not part
  // of the app and no assertion depends on it.
  await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });
  return { ctx, page };
}

test('host "Volver a la sala" brings both players back to the room lobby', async () => {
  test.setTimeout(300_000);
  const step = (name) => console.log(`  · ${name}`);
  const CLICK = { timeout: 30_000 };
  const browser = await chromium.launch();
  const players = [];
  let code = null;
  let api = null; // Supabase REST url + headers, captured from the host's own requests

  try {
    // ---- throwaway room: host creates, one guest joins -------------------
    const host = await newPlayer(browser);
    players.push(host);
    host.page.on('request', (request) => {
      const url = request.url();
      if (!url.includes('/rest/v1/')) return;
      const headers = request.headers();
      if (!headers.apikey || !headers.authorization) return;
      api = { base: new URL(url).origin, apikey: headers.apikey, authorization: headers.authorization };
    });

    step('host crea la sala');
    await host.page.getByRole('button', { name: 'Crear sala' }).click(CLICK);
    await host.page.getByPlaceholder('Tu nombre').fill(HOST);
    await host.page.getByRole('button', { name: 'Continuar' }).click(CLICK);
    await expect(host.page.getByText('Comparte este código')).toBeVisible({ timeout: 20_000 });
    code = await host.page.evaluate(() => JSON.parse(localStorage.getItem('impostor:session') ?? '{}').roomCode);
    expect(code, 'room code from the host session').toBeTruthy();

    step(`sala ${code}; entra el invitado`);
    const guest = await newPlayer(browser);
    players.push(guest);
    await guest.page.getByRole('button', { name: 'Unirme' }).click(CLICK);
    await guest.page.getByPlaceholder('Tu nombre').fill(GUEST);
    await guest.page.getByRole('button', { name: 'Continuar' }).click(CLICK);
    await guest.page.getByPlaceholder('CÓDIGO').fill(code);
    await guest.page.getByRole('button', { name: 'Entrar' }).click(CLICK);
    await expect(guest.page.getByText('Ya estás dentro')).toBeVisible({ timeout: 20_000 });
    expect(api, 'Supabase REST credentials captured from the app').toBeTruthy();

    // ---- tiny catalog + start, the way the app starts a Subasta ----------
    step('catálogo de prueba + empezar partida');
    const patched = await host.page.evaluate(
      async ({ api, code, catalog }) => {
        const res = await fetch(`${api.base}/rest/v1/rooms?id=eq.${code}`, {
          method: 'PATCH',
          headers: {
            apikey: api.apikey,
            authorization: api.authorization,
            'content-type': 'application/json',
            'x-app-proto': '2',
            prefer: 'return=minimal',
          },
          body: JSON.stringify({
            state: 'playing',
            started_at: new Date().toISOString(),
            config: { game: 'subasta', auction_theme: 'Qa prueba', auction_items: catalog.length, catalog },
          }),
        });
        return { status: res.status, body: await res.text() };
      },
      { api, code, catalog: CATALOG },
    );
    expect(patched.status, `room PATCH: ${patched.body}`).toBeLessThan(300);
    step(`PATCH ${patched.status}: ambas pantallas al juego`);

    for (const p of players) {
      await expect(p.page.locator('.item-name')).toHaveText(CATALOG[0].name, { timeout: 40_000 });
      // The shared snapshot has landed: both players are on this table.
      await expect(p.page.locator('.order-chip')).toHaveCount(2, { timeout: 40_000 });
    }

    // ---- play the two items through the registration sheet ---------------
    // The item only resolves when EVERY player's row says the same thing, so
    // both register first and the advance is asserted once, after both.
    const register = async (p, winner) => {
      await p.page.getByRole('button', { name: 'Registrar quién se lo quedó' }).click(CLICK);
      const sheet = p.page.locator('.register-sheet');
      await expect(sheet).toBeVisible({ timeout: 20_000 });
      await sheet.locator('.player-chip', { hasText: winner }).click(CLICK);
      await sheet.getByRole('button', { name: 'Confirmar' }).click(CLICK);
      await expect(sheet).toHaveCount(0, { timeout: 20_000 });
    };

    step('ítem 1: registran los dos');
    await register(host, HOST);
    await register(guest, HOST);
    for (const p of players) {
      await expect(p.page.locator('.item-name')).toHaveText(CATALOG[1].name, { timeout: 60_000 });
    }
    step('ítem 2: registran los dos (fin del juego)');
    await register(host, GUEST);
    await register(guest, GUEST);

    // ---- the shared end screen («Las mesas») -----------------------------
    for (const p of players) {
      await expect(p.page.getByRole('button', { name: 'Volver a la sala' })).toBeVisible({ timeout: 60_000 });
      await expect(p.page.getByText('Y el ganador es…')).toBeVisible();
      await expect(p.page.getByRole('heading', { name: '¡Que empiece el debate!' })).toBeVisible();
      // One table per player with the characters they won.
      await expect(p.page.locator('.mesa-name')).toHaveText([HOST, GUEST]);
      await expect(p.page.locator('.mesa-count')).toHaveText(['1 personaje', '1 personaje']);
      // The private scores come from the T11 RPC, which is not deployed yet:
      // every note is a «—» until it is. Both shapes are accepted here; a
      // money amount or a total is not (the debate decides, not the sum).
      const notes = p.page.locator('.mesa td.note');
      await expect(notes).toHaveCount(10, { timeout: 20_000 });
      for (const value of await notes.allTextContents()) {
        expect(value, `end-screen note «${value}»`).toMatch(/^(\d+\.\d|—)$/);
      }
      await expect(p.page.locator('.subasta-end-main')).not.toContainText('$');
      // «Salir» stays as the less prominent way to leave for good.
      await expect(p.page.getByRole('button', { name: 'Salir' })).toBeVisible();
    }
    step('pantalla final en ambos');
    await phoneCheck(host.page, 'subasta-end-host');

    // The guest taps first: it waits here, it is never sent home and it
    // deletes nothing.
    step('el invitado toca primero: espera');
    await guest.page.getByRole('button', { name: 'Volver a la sala' }).click(CLICK);
    await expect(guest.page.getByText('Esperando a que el anfitrión regrese a la sala…')).toBeVisible({ timeout: 15_000 });
    await expect(guest.page.getByRole('button', { name: 'Crear sala' })).toHaveCount(0);
    await expect(guest.page.getByRole('button', { name: 'Volver a la sala' })).toHaveCount(0);
    await phoneCheck(guest.page, 'subasta-end-waiting');
    const stillFinished = await roomRow(host.page, api, code, 'state');
    console.log(`  · room after the guest tap: ${JSON.stringify(stillFinished).slice(0, 200)}`);
    expect(stillFinished?.status, 'room read status').toBeLessThan(300);
    expect(stillFinished?.rows?.[0]?.state, 'a guest tap must not change the room').toBe('result');

    // The host brings everyone back to the room.
    step('el host vuelve a la sala');
    await host.page.getByRole('button', { name: 'Volver a la sala' }).click(CLICK);
    await expect(host.page.getByText('Comparte este código')).toBeVisible({ timeout: 30_000 });
    await expect(guest.page.getByText('Ya estás dentro')).toBeVisible({ timeout: 30_000 });
    for (const p of players) {
      await expect(p.page.getByText(HOST, { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(p.page.getByText(GUEST, { exact: true })).toBeVisible({ timeout: 20_000 });
    }
    await phoneCheck(host.page, 'subasta-lobby-back');

    // The room is a lobby again with the finished game's data gone, and the
    // host can set up the next Subasta.
    const read = await roomRow(host.page, api, code, 'state,config');
    expect(read?.status, `room read status for ${JSON.stringify(read)}`).toBeLessThan(300);
    const row = read?.rows?.[0] ?? null;
    expect(row?.state, JSON.stringify(read)).toBe('lobby');
    expect(row?.config?.game).toBe('subasta');
    for (const key of ['game_state', 'catalog', 'auction_items', 'auction_theme']) {
      expect(row?.config, `config kept ${key}`).not.toHaveProperty(key);
    }
    step('el host abre la configuración otra vez');
    await host.page.getByRole('button', { name: 'Configurar partida' }).click(CLICK);
    await expect(host.page.getByRole('heading', { name: 'Configurar subasta' })).toBeVisible({ timeout: 20_000 });
    await expect(host.page.getByPlaceholder('Personajes de Dragon Ball')).toBeVisible();
    await expect(host.page.getByRole('button', { name: /Generar catálogo/ })).toBeVisible();
    await phoneCheck(host.page, 'subasta-config-again');

    // ---- throwaway room goes away through the app itself -----------------
    step('el host sale: la sala se borra');
    await host.page.getByRole('button', { name: 'Volver' }).click(CLICK);
    await expect(host.page.getByText('Comparte este código')).toBeVisible({ timeout: 20_000 });
    await host.page.getByRole('button', { name: 'Salir' }).click(CLICK);
    await expect(host.page.getByRole('button', { name: 'Crear sala' })).toBeVisible({ timeout: 20_000 });
    const afterExit = await roomRow(host.page, api, code, 'id');
    expect(afterExit?.rows, 'the throwaway room is gone').toEqual([]);
  } finally {
    // Safety net for a failed run (a room must never outlive the test): the
    // same host-only delete the app performs. Then verify and close.
    if (api && code) await hostCleanup(players[0], api, code).catch(() => {});
    if (api && code) {
      const left = await roomExists(players[0], api, code).catch(() => null);
      console.log(`subasta end room ${code}: ${left ? 'STILL PRESENT' : 'deleted'}`);
    }
    for (const p of players) await p.ctx.close().catch(() => {});
    await browser.close();
  }
});

/** Read the throwaway room row from the browser (rooms are public to read). */
async function roomRow(page, api, code, select) {
  return page.evaluate(
    async ({ api, code, select }) => {
      const res = await fetch(`${api.base}/rest/v1/rooms?id=eq.${code}&select=${select}`, {
        headers: { apikey: api.apikey, authorization: api.authorization, accept: 'application/json' },
      });
      const text = await res.text();
      let rows = null;
      try {
        rows = JSON.parse(text);
      } catch {
        rows = text;
      }
      return { status: res.status, rows };
    },
    { api, code, select },
  );
}

/** Delete the throwaway room with the host's own credentials (RLS: host only). */
async function hostCleanup(host, api, code) {
  if (!host) return;
  await host.page.evaluate(
    async ({ api, code }) => {
      await fetch(`${api.base}/rest/v1/rooms?id=eq.${code}`, {
        method: 'DELETE',
        headers: { apikey: api.apikey, authorization: api.authorization, 'x-app-proto': '2' },
      });
    },
    { api, code },
  );
}

async function roomExists(host, api, code) {
  const read = await roomRow(host.page, api, code, 'id');
  return Array.isArray(read?.rows) && read.rows.length > 0;
}

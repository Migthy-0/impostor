/** Build this page was served with (injected by vite.config.js). */
export const BUILD_ID = __APP_BUILD__;

export const OUTDATED_MSG = 'Hay una versión nueva del juego. Recarga el navegador para entrar a la sala.';

/**
 * True when the server publishes another build than this page. Fails open on
 * network errors so a flaky connection never blocks a valid player.
 */
export async function isOutdated() {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const { build } = await res.json();
    return typeof build === 'string' && build !== BUILD_ID;
  } catch {
    return false;
  }
}

/**
 * Protocol the database expects on every join and room creation. Bump it when
 * the server contract changes; pages that predate this header send nothing and
 * are refused by the database (migration 0014), so cached tabs cannot join.
 */
export const APP_PROTO = '2';

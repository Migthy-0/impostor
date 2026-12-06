// Each player keeps one color for the whole game. It comes from the player id,
// so every screen agrees without any stored data.
export const PLAYER_COLORS = [
  '#ff5f7e', '#5fd4ff', '#ffcc66', '#6ee7a0',
  '#ff9f5a', '#7aa2ff', '#c49bff', '#4fd1c5',
];

/** FNV-1a 32-bit hash of the id, mapped to the palette. */
export function colorFor(playerId) {
  let h = 0x811c9dc5;
  for (const ch of String(playerId)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return PLAYER_COLORS[(h >>> 0) % PLAYER_COLORS.length];
}

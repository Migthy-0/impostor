// Pure round rules shared by the Edge Function round-action.
// No Deno or Supabase APIs here, so node --test can exercise the real logic.

/**
 * Result written when the host reveals the impostor after IRL voting.
 * Publishes the impostor player(s) and the secret word with no vote tally and
 * no win/lose framing. `votes: []` stays for old clients that still render the
 * previous result ticket without crashing.
 */
export function revealResult({ players, impostorIds, word }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const impostorPlayers = impostorIds.map((id) => {
    const p = byId.get(id) ?? { id, name: id, avatar: null };
    return { id: p.id, name: p.name, avatar: p.avatar ?? null };
  });
  return {
    phase: 'reveal',
    impostors: impostorPlayers.map((p) => p.name),
    impostor_players: impostorPlayers,
    word: word ?? '',
    votes: [],
    tie: false,
    caught: false,
  };
}

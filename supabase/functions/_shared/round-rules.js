// Pure round rules shared by the Edge Functions (cast-vote, round-action).
// No Deno or Supabase APIs here, so node --test can exercise the real logic.

/**
 * From this many players in the room, an elimination does not end the round:
 * the game goes on until the impostors are all out or they equal the crew.
 * Below it (3 or 4 players) the first elimination ends the round.
 */
export const CONTINUE_MIN_PLAYERS = 5;

/** Players still in the game, keeping the join order. */
export function alivePlayers(playerIds, eliminated = []) {
  const out = new Set(eliminated);
  return playerIds.filter((id) => !out.has(id));
}

/** Target stored for a skipped vote (timeout or "omitir"): the nil UUID, never a player. */
export const SKIP = '00000000-0000-0000-0000-000000000000';

/**
 * Decide what the current vote round is.
 *   pending  -> not everyone alive has voted yet
 *   tie      -> several players share the most votes; nobody is eliminated
 *   eliminated -> one player is out; `continues` says if the game goes on
 *
 * `votes` is [{ voter, target }] for this round only.
 */
export function resolveVote({ playerIds, impostorIds, eliminated = [], votes }) {
  const alive = alivePlayers(playerIds, eliminated);
  if (votes.length < alive.length) {
    return { kind: 'pending', expected: alive.length, cast: votes.length };
  }

  // A skipped vote (timeout or "omitir") counts as a vote for nobody. It competes
  // like a candidate: if it shares the most votes, or has them alone, nobody is
  // eliminated and the round is a tie.
  const counts = Object.fromEntries([...alive, SKIP].map((id) => [id, 0]));
  for (const v of votes) {
    if (v.target in counts) counts[v.target] += 1;
  }
  const max = Math.max(...Object.values(counts));
  const candidates = [...alive, SKIP].filter((id) => counts[id] === max);
  if (candidates.length > 1 || candidates[0] === SKIP) {
    return { kind: 'tie', winners: candidates.filter((id) => id !== SKIP), counts };
  }
  const winners = candidates;

  const target = winners[0];
  const wasImpostor = impostorIds.includes(target);
  const impostorsLeft = impostorIds.filter((id) => !eliminated.includes(id) && id !== target).length;
  const crewLeft = alive.length - 1 - impostorsLeft;
  const continues =
    playerIds.length >= CONTINUE_MIN_PLAYERS && impostorsLeft > 0 && impostorsLeft < crewLeft;

  return { kind: 'eliminated', target, wasImpostor, impostorsLeft, crewLeft, continues, counts };
}

/** End-of-round verdict once the host stops a multi-impostor game. */
export function endRoundCaught(impostorIds, eliminated) {
  return impostorIds.every((id) => eliminated.includes(id));
}

/** Result shape written to rooms.config.result when a round ends. */
export function finalResult({ players, impostorIds, word, counts, winners, tie, caught }) {
  const nameOf = (id) => players.find((p) => p.id === id)?.name ?? id;
  return {
    votes: players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar ?? null,
      votes: counts[p.id] ?? 0,
    })),
    winners: winners.map(nameOf),
    impostors: impostorIds.map(nameOf),
    word,
    tie,
    caught,
  };
}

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

/**
 * The role of an eliminated player is public only when the host turned on
 * "revelar impostor al expulsar". Otherwise the server never writes it down.
 */
export function eliminationReveal({ revealOnEliminate, wasImpostor }) {
  return revealOnEliminate ? { was_impostor: !!wasImpostor } : null;
}

/**
 * Role-related fields of a public elimination. With the reveal option off
 * nothing here may hint at the role: even the number of impostors left gives
 * it away (total known, minus one).
 */
export function publicElimination({ revealOnEliminate, wasImpostor, impostorsLeft }) {
  if (!revealOnEliminate) return {};
  return { revealed: { was_impostor: !!wasImpostor }, impostors_left: impostorsLeft };
}

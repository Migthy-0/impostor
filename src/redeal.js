/**
 * A re-deal is recognised ONLY by a changed rooms.started_at. The host's
 * "continue" after an elimination also sets state 'playing' but keeps it.
 * `known` empty means the caller has nothing to compare with and must adopt
 * `incoming` instead of reacting.
 */
export function isNewRound(known, incoming) {
  return (
    typeof known === 'string' && known !== '' &&
    typeof incoming === 'string' && incoming !== '' &&
    known !== incoming
  );
}

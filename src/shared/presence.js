/**
 * Pure host-liveness detector. Clocks differ between devices, so instead of
 * comparing `last_seen` to the local clock we detect that the value STOPPED
 * CHANGING as seen by this observer.
 */
export function createPresenceTracker({ staleAfterMs }) {
  let last;
  let changedAt = null;
  return {
    observe(lastSeen, nowMs) {
      if (changedAt === null) {
        last = lastSeen ?? null;
        changedAt = nowMs;
        return 'alive';
      }
      if (lastSeen != null && lastSeen !== last) {
        last = lastSeen;
        changedAt = nowMs;
        return 'alive';
      }
      return nowMs - changedAt >= staleAfterMs ? 'gone' : 'alive';
    },
  };
}

-- Registrations rows are ephemeral: once an item resolves, whoever runs the
-- resolution clears every row for that item so a later re-open can't revive
-- it. Without a DELETE policy Postgres silently reports success but deletes
-- nothing (row-level security denies by default) and the game never advances.

create policy "registrations clearable in game" on subasta_registrations
  for delete using (true);

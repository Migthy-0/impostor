-- Subasta registrations: the HOST is the auctioneer.
-- Only the room's host registers, corrects or removes who won each lot and
-- at what price; every other phone shows the same live board read-only. So
-- INSERT/UPDATE/DELETE are restricted to rooms.host_id = auth.uid(), while
-- SELECT stays open to the room's players for the shared board and realtime.
-- Existing rows are untouched; this migration only replaces the policies.
--
-- Rollback: drop the three "host ... registration" policies below and
-- recreate the own-row policies from 0018 / 0026:
--   create policy "player writes own registration" on subasta_registrations
--     for insert with check (auth.uid() = player_id);
--   create policy "player updates own registration" on subasta_registrations
--     for update using (auth.uid() = player_id)
--     with check (auth.uid() = player_id);
--   create policy "player clears own registration" on subasta_registrations
--     for delete using (auth.uid() = player_id and exists (
--       select 1 from players p
--       where p.room_code = subasta_registrations.room_code
--         and p.id = auth.uid()
--     ));

alter table public.subasta_registrations enable row level security;

-- The live board is readable by every player in the room (and realtime).
drop policy if exists "registrations readable" on subasta_registrations;
create policy "registrations readable" on subasta_registrations
  for select using (true);

-- Remove every previous own-row write policy.
drop policy if exists "player writes own registration" on subasta_registrations;
drop policy if exists "player updates own registration" on subasta_registrations;
drop policy if exists "player clears own registration" on subasta_registrations;

-- Only the room's host writes the winner and price for a lot.
drop policy if exists "host writes registration" on subasta_registrations;
create policy "host writes registration" on subasta_registrations
  for insert with check (
    exists (
      select 1
      from rooms r
      where r.id = subasta_registrations.room_code
        and r.host_id = auth.uid()
    )
  );

drop policy if exists "host updates registration" on subasta_registrations;
create policy "host updates registration" on subasta_registrations
  for update
  using (
    exists (
      select 1
      from rooms r
      where r.id = subasta_registrations.room_code
        and r.host_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from rooms r
      where r.id = subasta_registrations.room_code
        and r.host_id = auth.uid()
    )
  );

drop policy if exists "host deletes registration" on subasta_registrations;
create policy "host deletes registration" on subasta_registrations
  for delete using (
    exists (
      select 1
      from rooms r
      where r.id = subasta_registrations.room_code
        and r.host_id = auth.uid()
    )
  );

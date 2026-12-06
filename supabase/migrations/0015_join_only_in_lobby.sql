-- A player can only insert themselves into a room that is still in the lobby.
-- join_room already checked this, but the direct insert policy did not: a
-- request made by hand could add a player mid-game, who would then have to
-- tap "listo" and block every later vote.
drop policy if exists "joiner inserts self" on players;
create policy "joiner inserts self" on players for insert
  with check (
    auth.uid() = id
    and app_proto_ok()
    and exists (select 1 from rooms r where r.id = room_code and r.state = 'lobby')
  );

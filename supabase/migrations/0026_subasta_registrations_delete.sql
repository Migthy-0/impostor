-- Subasta registrations: the 0020 DELETE policy was open to every
-- authenticated client, so any device could wipe any room's registrations by
-- hand. Narrow deletion to the caller's own row while they are still a member
-- of that room. Normal undo/removal keeps working through this own-row DELETE.
--
-- The host still needs one operation that own-row DELETE cannot express:
-- removing a lot from «Últimos lotes» must clear every phone's registration
-- rows for that item. That single case goes through the security-definer RPC
-- below, scoped to the room's host and one (room, item_index) pair.

drop policy if exists "registrations clearable in game" on subasta_registrations;

drop policy if exists "player clears own registration" on subasta_registrations;
create policy "player clears own registration" on subasta_registrations
  for delete using (
    auth.uid() = player_id
    and exists (
      select 1
      from players p
      where p.room_code = subasta_registrations.room_code
        and p.id = auth.uid()
    )
  );

drop function if exists public.subasta_clear_item(text, int);

create or replace function public.subasta_clear_item(p_code text, p_item_index int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_item_index is null or p_item_index < 0 then
    raise exception 'invalid item index' using errcode = '22023';
  end if;
  if not exists (
    select 1
    from rooms r
    where r.id = p_code
      and r.host_id = me
  ) then
    raise exception 'not the host of this room' using errcode = '42501';
  end if;

  delete from public.subasta_registrations
  where room_code = p_code
    and item_index = p_item_index;
end;
$$;

revoke all on function public.subasta_clear_item(text, int) from public, anon, authenticated;
grant execute on function public.subasta_clear_item(text, int) to authenticated;

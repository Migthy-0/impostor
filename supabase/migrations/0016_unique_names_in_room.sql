-- Two players cannot share a name in the same room (case and spaces ignored).
-- The same player may rejoin with their own name: the check skips their id.
create or replace function join_room(p_code text, p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r rooms;
begin
  if not app_proto_ok() then
    raise exception 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.'
      using errcode = '42501';
  end if;
  select * into r from rooms where id = p_code;
  if not found then raise exception 'No existe la sala'; end if;
  if r.state <> 'lobby' then raise exception 'La partida ya empezó'; end if;
  if exists (
    select 1 from players
    where room_code = p_code
      and id <> auth.uid()
      and lower(btrim(name)) = lower(btrim(p_name))
  ) then
    raise exception 'Ese nombre ya está en la sala. Elige otro.';
  end if;
  insert into players(room_code, id, name)
  values (p_code, auth.uid(), p_name)
  on conflict (room_code, id) do update set name = excluded.name;
end;
$$;

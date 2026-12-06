-- Stale tabs cannot join. A page sends its protocol in the x-app-proto header
-- (src/version.js APP_PROTO). Pages cached from before this change send no
-- header, so joining, creating a room and inserting players are refused for
-- them. PostgREST exposes the request headers as request.headers (JSON).

create or replace function app_proto_ok()
returns boolean
language sql
stable
as $$
  select coalesce(current_setting('request.headers', true)::json ->> 'x-app-proto', '') = '2';
$$;

-- join_room: the definition below is the one live in production before this
-- migration (it was never in the repo); the only change is the protocol gate.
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
  insert into players(room_code, id, name)
  values (p_code, auth.uid(), p_name)
  on conflict (room_code, id) do update set name = excluded.name;
end;
$$;

drop policy if exists "host creates room" on rooms;
create policy "host creates room" on rooms for insert
  with check (auth.uid() = host_id and app_proto_ok());

drop policy if exists "joiner inserts self" on players;
create policy "joiner inserts self" on players for insert
  with check (auth.uid() = id and app_proto_ok());

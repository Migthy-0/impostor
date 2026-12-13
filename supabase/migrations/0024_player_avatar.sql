-- Player avatars: an icon from our own gallery (src/avatars.js), picked on the
-- name screen. Nobody registers and nothing is uploaded: the id lives in the
-- player's row, which is deleted with the room (FK cascade). Nullable on
-- purpose — rooms created before the gallery (and anyone who picks nothing)
-- keep the classic colored dot the client derives from the player id.
--
-- The gallery ids are the lucide file names, so the client map, this list and
-- the picker name the same icons. Never trust the client: the constraint (and
-- the sanitizing below in join_room) only let a gallery id through.

alter table players add column if not exists avatar text;

alter table players drop constraint if exists players_avatar_gallery;
alter table players add constraint players_avatar_gallery
  check (
    avatar is null
    or avatar in (
      'cat', 'dog', 'rabbit', 'ghost', 'skull', 'crown', 'flame', 'star',
      'heart', 'rocket', 'gamepad-2', 'music', 'pizza', 'cherry', 'zap', 'moon'
    )
  );

-- join_room gains an optional p_avatar. It is recreated (not overloaded): with
-- both join_room(text, text) and join_room(text, text, text) alive, the 2-arg
-- call the deployed client makes would be ambiguous and every join would fail.
-- The default keeps that old call working; the protocol gate and the
-- unique-name rule stay exactly as before.
drop function if exists join_room(text, text);

create or replace function join_room(p_code text, p_name text, p_avatar text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
  v_avatar text;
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

  -- Only a gallery id is stored; anything else becomes "no icon" (dot).
  v_avatar := case
    when p_avatar in (
      'cat', 'dog', 'rabbit', 'ghost', 'skull', 'crown', 'flame', 'star',
      'heart', 'rocket', 'gamepad-2', 'music', 'pizza', 'cherry', 'zap', 'moon'
    ) then p_avatar
    else null
  end;

  insert into players(room_code, id, name, avatar)
  values (p_code, auth.uid(), p_name, v_avatar)
  -- A rejoin without an icon (resume, old client) keeps the one already saved.
  on conflict (room_code, id) do update
    set name = excluded.name,
        avatar = coalesce(excluded.avatar, players.avatar);
end;
$$;

-- Same access as the function it replaces (authenticated players only).
grant execute on function join_room(text, text, text) to authenticated;

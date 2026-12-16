-- Rename yourself inside a room's waiting lobby. The client never updates the
-- players table directly: this RPC is the only write path for a rename, and it
-- only touches auth.uid()'s own row while the room is still in lobby.
--
-- Same invariants as join_room: the app protocol gate stays closed for stale
-- tabs (0014), names are unique in the room ignoring case and outer spaces, and
-- the avatar must be a gallery id from 0024. A null/unknown avatar keeps the
-- icon already saved on the row, so renaming never loses it.
create or replace function rename_player(p_code text, p_name text, p_avatar text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
  v_name text;
  v_avatar text;
begin
  if not app_proto_ok() then
    raise exception 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.'
      using errcode = '42501';
  end if;
  select * into r from rooms where id = p_code;
  if not found then raise exception 'No existe la sala'; end if;
  if r.state <> 'lobby' then raise exception 'La partida ya empezó'; end if;

  v_name := btrim(p_name);
  if v_name = '' then
    raise exception 'Escribe tu nombre para continuar';
  end if;
  if char_length(v_name) > 16 then
    raise exception 'El nombre no puede tener más de 16 letras';
  end if;

  if exists (
    select 1 from players
    where room_code = p_code
      and id <> auth.uid()
      and lower(btrim(name)) = lower(btrim(p_name))
  ) then
    raise exception 'Ese nombre ya está en la sala. Elige otro.';
  end if;

  -- Only a gallery id is stored; anything else keeps the existing icon.
  v_avatar := case
    when p_avatar in (
      'cat', 'dog', 'rabbit', 'ghost', 'skull', 'crown', 'flame', 'star',
      'heart', 'rocket', 'gamepad-2', 'music', 'pizza', 'cherry', 'zap', 'moon'
    ) then p_avatar
    else null
  end;

  update players
    set name = v_name,
        avatar = coalesce(v_avatar, avatar)
  where id = auth.uid()
    and room_code = p_code;
  if not found then raise exception 'No estás en esta sala'; end if;
end;
$$;

-- Authenticated players only, like join_room.
grant execute on function rename_player(text, text, text) to authenticated;

-- Basta: the host rolls one shared letter die for the whole room and, once the
-- family likes the letter, starts the round. Two RPCs own the flow so every
-- client sees the same letter while the room is still in lobby (S6): basta_roll
-- can be called again any number of times, basta_start flips the room to
-- playing only when a rolled letter already exists.
--
-- Invariants: same app protocol gate as join_room (0014); only an existing
-- room in lobby can roll or start; only its host (auth.uid() = rooms.host_id)
-- may call either; the letter is uniform over the 27-letter Spanish alphabet
-- (Ñ included); and the config jsonb is merged (never replaced) so game,
-- basta_mode, the rolled letter and any other saved keys survive.
create or replace function basta_roll(p_code text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
  v_alphabet text := 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
  v_letter text;
begin
  if not app_proto_ok() then
    raise exception 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.'
      using errcode = '42501';
  end if;

  select * into r from rooms where id = p_code;
  if not found then raise exception 'No existe la sala'; end if;
  if r.host_id is distinct from auth.uid() then
    raise exception 'Solo el host puede lanzar el dado';
  end if;
  if r.state <> 'lobby' then raise exception 'La partida ya empezó'; end if;

  -- Uniform pick over the 27 characters (PostgreSQL length/substr are chars).
  v_letter := substr(
    v_alphabet,
    1 + floor(random() * char_length(v_alphabet))::int,
    1
  );

  -- Keeps the room in lobby so the host can re-roll as many times as needed.
  update rooms
    set config = coalesce(config, '{}'::jsonb) || jsonb_build_object(
          'basta_letter', v_letter,
          'basta_rolled_at', now()
        )
  where id = p_code;

  return v_letter;
end;
$$;

-- Authenticated players only, like join_room; the host/lobby checks are inside.
grant execute on function basta_roll(text) to authenticated;

-- Separate start: requires the host's already-rolled letter in config and
-- flips the lobby room to playing without touching the rest of config.
create or replace function basta_start(p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
  v_letter text;
begin
  if not app_proto_ok() then
    raise exception 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.'
      using errcode = '42501';
  end if;

  select * into r from rooms where id = p_code;
  if not found then raise exception 'No existe la sala'; end if;
  if r.host_id is distinct from auth.uid() then
    raise exception 'Solo el host puede iniciar la partida';
  end if;
  if r.state <> 'lobby' then raise exception 'La partida ya empezó'; end if;

  v_letter := btrim(coalesce(r.config->>'basta_letter', ''));
  if char_length(v_letter) <> 1 or v_letter !~ '^[A-ZÑ]$' then
    raise exception 'Primero lanza el dado';
  end if;

  update rooms
    set state = 'playing',
        started_at = now()
  where id = p_code;
end;
$$;

-- Authenticated players only, like join_room; the host/lobby/letter checks are inside.
grant execute on function basta_start(text) to authenticated;

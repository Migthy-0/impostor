-- Basta next round: after the points table the host sends the room back to
-- the waiting lobby with the same players (S9). Only a room in result can be
-- reset by its host. The shared config keeps game, basta_mode,
-- basta_categories and any other saved keys, dropping only the rolled letter
-- and its timestamp so the host can roll again before starting; the private
-- answer sheets of the room are deleted in the same call so every player
-- writes a fresh sheet in the next round.
--
-- Invariants: same app protocol gate as join_room (0014); only an existing
-- room in result can start another round; only its host
-- (auth.uid() = rooms.host_id) may call it; config is subtracted, never
-- replaced; players stay in the room and basta_answers rows die with the
-- reset (or with the room via FK cascade).
create or replace function basta_next_round(p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
begin
  if not app_proto_ok() then
    raise exception 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.'
      using errcode = '42501';
  end if;

  select * into r from rooms where id = p_code;
  if not found then raise exception 'No existe la sala'; end if;
  if r.host_id is distinct from auth.uid() then
    raise exception 'Solo el host puede iniciar otra ronda';
  end if;
  if r.state <> 'result' then raise exception 'La partida todavía no termina'; end if;

  update rooms
    set state = 'lobby',
        started_at = null,
        config = coalesce(config, '{}'::jsonb) - 'basta_letter' - 'basta_rolled_at'
  where id = p_code;

  delete from basta_answers where room_code = p_code;
end;
$$;

-- Authenticated players only, like join_room; the room/host/result checks are inside.
grant execute on function basta_next_round(text) to authenticated;

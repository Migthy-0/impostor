-- Vote timer: the vote opens for everybody once every alive player taps
-- "Todos listos, a votar". The server then stores ONE deadline (epoch ms) in
-- rooms.config.vote_deadline, so every phone counts down the same clock.

alter table players add column if not exists ready_at timestamptz;

/**
 * vote_ready: the caller is ready to vote. When every alive player is ready and
 * no deadline is set yet, the deadline is fixed now + vote_seconds (default 25).
 * Eliminated players are not waited for. The room row lock keeps two taps from
 * racing each other into two deadlines.
 */
create or replace function vote_ready(p_code text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  room rooms%rowtype;
  gone jsonb;
  alive_count int;
  ready_count int;
  seconds int;
  deadline bigint;
begin
  if me is null then raise exception 'not signed in'; end if;

  select * into room from rooms where id = p_code for update;
  if not found then raise exception 'room not found'; end if;
  if room.state <> 'playing' then raise exception 'the round is not running'; end if;
  if not exists (select 1 from players where room_code = p_code and id = me) then
    raise exception 'not a player in this room';
  end if;

  gone := coalesce(room.config -> 'eliminated', '[]'::jsonb);
  if gone ? me::text then raise exception 'you were eliminated from this game'; end if;

  update players set ready_at = now() where room_code = p_code and id = me;

  select count(*) into alive_count from players
    where room_code = p_code and not (gone ? id::text);
  select count(*) into ready_count from players
    where room_code = p_code and ready_at is not null and not (gone ? id::text);

  if room.config ->> 'vote_deadline' is null and ready_count >= alive_count then
    seconds := coalesce((room.config ->> 'vote_seconds')::int, 25);
    deadline := (extract(epoch from now()) * 1000)::bigint + seconds * 1000;
    update rooms
      set config = room.config || jsonb_build_object('vote_deadline', deadline)
      where id = p_code;
    return json_build_object('ready', ready_count, 'of', alive_count, 'deadline', deadline);
  end if;

  return json_build_object(
    'ready', ready_count,
    'of', alive_count,
    'deadline', room.config ->> 'vote_deadline'
  );
end;
$$;

revoke all on function vote_ready(text) from public;
grant execute on function vote_ready(text) to authenticated;

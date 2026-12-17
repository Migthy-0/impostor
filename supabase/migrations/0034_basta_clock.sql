-- Basta server clock sample for the shared countdown (S1).
--
-- S1: basta_progress keeps the 0033 guards, locks and expiry semantics and
-- adds server_now, a timestamp sampled once with clock_timestamp() right after
-- the room row lock (not the transaction start now()). Clients estimate the
-- server clock from their request midpoint so every phone shows the same
-- remaining second instead of drifting with its own device clock.
--
-- The extra output column changes the return type, so the function is dropped
-- and recreated with the same security definer/search_path and authenticated
-- grant. No room state, config, answers or other objects are modified.

drop function if exists public.basta_progress(text);

create or replace function public.basta_progress(p_code text)
returns table (player_id uuid, finished boolean, server_now timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
  v_deadline_text text;
  v_server_now timestamptz;
begin
  select * into r from rooms where id = p_code for update;
  if not found then return; end if;

  v_server_now := clock_timestamp();

  if r.state = 'playing' then
    v_deadline_text := coalesce(r.config->>'basta_deadline', '');
    if v_deadline_text <> '' and v_deadline_text::timestamptz <= v_server_now then
      update rooms set state = 'result' where id = p_code and state = 'playing';
      r.state := 'result';
    end if;
  end if;

  if r.state not in ('playing', 'result') then return; end if;

  return query
    select p.id as player_id,
           (a.finished_at is not null) as finished,
           v_server_now as server_now
    from players p
    left join basta_answers a
      on a.room_code = p.room_code
     and a.player_id = p.id
    where p.room_code = p_code
      and r.state in ('playing', 'result')
    order by p.joined_at, p.id;
end;
$$;

grant execute on function public.basta_progress(text) to authenticated;

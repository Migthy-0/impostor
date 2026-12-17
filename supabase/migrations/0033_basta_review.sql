-- Basta round closing and score review (S1, S2, S5, S6).
--
-- S1: basta_answer keeps the sticky true mark, rejects false autosaves while
-- the sheet is marked, and basta_unfinish unlocks only the caller sheet while
-- retaining its answers; empty/partial sheets can always be marked.
-- S2: when ceil(total players / 2) players are marked, basta_answer merges
-- config.basta_deadline = now() + 15s (once, never extended). basta_progress
-- locks the room, expires an overdue playing round to result and keeps the
-- exact (player_id, finished) row shape. Late basta_answer/basta_unfinish
-- writes are rejected; all players marked closes the room immediately.
-- S5/S6: basta_score_overrides is the private host correction table (RLS on,
-- no client policy/grant, rows die with the room). basta_set_score lets the
-- host set 0/25/50 on a non-empty answer of a result room before confirming;
-- basta_scores adds corrected while keeping automatic scoring and locking
-- empty answers at zero. basta_confirm_scores merges config.basta_confirmed =
-- true; basta_next_round requires that confirmation and clears letter,
-- rolled_at, deadline, confirmed, answer rows and score overrides.
--
-- Invariants: same app protocol gate as join_room (0014); every mutation of
-- room state/config/answers/overrides locks the room row FOR UPDATE; only the
-- host adjusts/confirms/resets; only a room player answers/unfinishes; config
-- keys are merged or subtracted, never replaced; other rooms are untouched.

create or replace function basta_answer(
  p_code text,
  p_answers jsonb,
  p_finished boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
  v_categories jsonb;
  v_key text;
  v_value jsonb;
  v_text text;
  v_clean jsonb := '{}'::jsonb;
  v_existing basta_answers;
  v_total int;
  v_finished int;
  v_deadline_text text;
begin
  if not app_proto_ok() then
    raise exception 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.'
      using errcode = '42501';
  end if;

  select * into r from rooms where id = p_code for update;
  if not found then raise exception 'No existe la sala'; end if;
  if r.state <> 'playing' then
    raise exception 'La partida ya terminó';
  end if;
  if not exists (
    select 1 from players p
    where p.room_code = p_code and p.id = auth.uid()
  ) then
    raise exception 'No estás en esta sala';
  end if;

  v_deadline_text := coalesce(r.config->>'basta_deadline', '');
  if v_deadline_text <> '' and v_deadline_text::timestamptz <= now() then
    raise exception 'El tiempo de la ronda terminó';
  end if;

  v_categories := r.config->'basta_categories';
  if p_answers is not null and jsonb_typeof(p_answers) = 'object' then
    for v_key, v_value in select key, value from jsonb_each(p_answers) loop
      if jsonb_typeof(v_categories) = 'array' and v_categories ? v_key then
        v_text := case
          when jsonb_typeof(v_value) = 'string' then btrim(v_value #>> '{}')
          else ''
        end;
        v_text := left(v_text, 60);
        v_clean := v_clean || jsonb_build_object(v_key, v_text);
      end if;
    end loop;
  end if;

  select * into v_existing
  from basta_answers
  where room_code = p_code and player_id = auth.uid();

  if found and v_existing.finished_at is not null then
    if not coalesce(p_finished, false)
       or v_existing.answers is distinct from v_clean then
      raise exception 'Ya marcaste basta: la hoja está bloqueada';
    end if;
  end if;

  insert into basta_answers (room_code, player_id, answers, finished_at, updated_at)
  values (
    p_code,
    auth.uid(),
    v_clean,
    case when coalesce(p_finished, false) then now() end,
    now()
  )
  on conflict (room_code, player_id) do update
    set answers = excluded.answers,
        updated_at = now(),
        finished_at = coalesce(basta_answers.finished_at, excluded.finished_at);

  select count(*)::int into v_total
  from players p
  where p.room_code = p_code;

  select count(*)::int into v_finished
  from players p
  where p.room_code = p_code
    and exists (
      select 1 from basta_answers a
      where a.room_code = p_code
        and a.player_id = p.id
        and a.finished_at is not null
    );

  if v_total > 0 and v_finished >= v_total then
    update rooms set state = 'result' where id = p_code and state = 'playing';
  elsif v_total > 0
    and v_finished >= ((v_total + 1) / 2)
    and coalesce(r.config->>'basta_deadline', '') = '' then
    update rooms
      set config = coalesce(config, '{}'::jsonb)
        || jsonb_build_object('basta_deadline', now() + interval '15 seconds')
    where id = p_code;
  end if;
end;
$$;

grant execute on function basta_answer(text, jsonb, boolean) to authenticated;

-- Unlocks the caller's marked sheet so it can edit again (S1). Retains the
-- stored answers and never touches other players or the round deadline.
create or replace function basta_unfinish(p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
  v_deadline_text text;
begin
  if not app_proto_ok() then
    raise exception 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.'
      using errcode = '42501';
  end if;

  select * into r from rooms where id = p_code for update;
  if not found then raise exception 'No existe la sala'; end if;
  if r.state <> 'playing' then
    raise exception 'La partida ya terminó';
  end if;
  if not exists (
    select 1 from players p
    where p.room_code = p_code and p.id = auth.uid()
  ) then
    raise exception 'No estás en esta sala';
  end if;

  v_deadline_text := coalesce(r.config->>'basta_deadline', '');
  if v_deadline_text <> '' and v_deadline_text::timestamptz <= now() then
    raise exception 'El tiempo de la ronda terminó';
  end if;

  update basta_answers
    set finished_at = null,
        updated_at = now()
  where room_code = p_code
    and player_id = auth.uid();
end;
$$;

grant execute on function basta_unfinish(text) to authenticated;

-- Progress locks the room row so expiry is race-safe with answers and
-- concurrent progress calls, then returns the same two-column row shape.
create or replace function public.basta_progress(p_code text)
returns table (player_id uuid, finished boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
  v_deadline_text text;
begin
  select * into r from rooms where id = p_code for update;
  if not found then return; end if;

  if r.state = 'playing' then
    v_deadline_text := coalesce(r.config->>'basta_deadline', '');
    if v_deadline_text <> '' and v_deadline_text::timestamptz <= now() then
      update rooms set state = 'result' where id = p_code and state = 'playing';
      r.state := 'result';
    end if;
  end if;

  if r.state not in ('playing', 'result') then return; end if;

  return query
    select p.id as player_id,
           (a.finished_at is not null) as finished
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

-- Private host corrections per player/category cell. Same privacy model as
-- basta_answers: RLS on, no client policy/grant, only service_role and the
-- security-definer RPCs below touch it.
create table if not exists public.basta_score_overrides (
  room_code text not null references rooms(id) on delete cascade,
  player_id uuid not null,
  category text not null,
  points int not null,
  updated_at timestamptz not null default now(),
  primary key (room_code, player_id, category)
);

alter table public.basta_score_overrides enable row level security;
revoke all on public.basta_score_overrides from anon, authenticated;
grant all on public.basta_score_overrides to service_role;

-- Automatic points table plus host overrides. Empty answers stay locked at
-- zero; corrected is true only when an override row exists.
drop function if exists public.basta_scores(text);

create or replace function public.basta_scores(p_code text)
returns table (
  player_id uuid,
  name text,
  category text,
  answer text,
  points int,
  corrected boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with room as (
    select r.id, r.config
    from rooms r
    where r.id = p_code
      and r.state = 'result'
      and exists (
        select 1 from players p
        where p.room_code = p_code
          and p.id = auth.uid()
      )
  ),
  cats as (
    select c.category, c.ord
    from room
    cross join lateral jsonb_array_elements_text(
      case
        when jsonb_typeof(room.config->'basta_categories') = 'array'
          then room.config->'basta_categories'
        else '[]'::jsonb
      end
    ) with ordinality as c(category, ord)
  ),
  letter as (
    select lower(translate(
      btrim(coalesce(room.config->>'basta_letter', '')),
      'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑáàäâéèëêíìïîóòöôúùüûñ',
      'AAAAEEEEIIIIOOOOUUUUNaaaaeeeeiiiioooouuuun'
    )) as norm
    from room
  ),
  rows as (
    select
      p.id as player_id,
      p.name,
      c.category,
      c.ord as cat_ord,
      coalesce(a.answers->>c.category, '') as answer,
      lower(translate(
        btrim(coalesce(a.answers->>c.category, '')),
        'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑáàäâéèëêíìïîóòöôúùüûñ',
        'AAAAEEEEIIIIOOOOUUUUNaaaaeeeeiiiioooouuuun'
      )) as norm_answer
    from room
    join players p on p.room_code = room.id
    cross join cats c
    left join basta_answers a
      on a.room_code = room.id
     and a.player_id = p.id
  ),
  validity as (
    select
      rows.player_id,
      rows.name,
      rows.category,
      rows.cat_ord,
      rows.answer,
      rows.norm_answer,
      (rows.norm_answer <> '' and left(rows.norm_answer, 1) = letter.norm) as valid
    from rows
    cross join letter
  ),
  counts as (
    select v.category, v.norm_answer, count(*)::int as n
    from validity v
    where v.valid
    group by v.category, v.norm_answer
  )
  select
    v.player_id,
    v.name,
    v.category,
    v.answer,
    coalesce(
      case
        when btrim(v.answer) = '' then 0
        when o.player_id is not null then o.points
      end,
      case
        when not v.valid then 0
        when coalesce(cnt.n, 0) >= 2 then 25
        else 50
      end
    )::int as points,
    (o.player_id is not null) as corrected
  from validity v
  left join counts cnt
    on cnt.category = v.category
   and cnt.norm_answer = v.norm_answer
  left join basta_score_overrides o
    on o.room_code = p_code
   and o.player_id = v.player_id
   and o.category = v.category
  order by v.name, v.player_id, v.cat_ord;
$$;

grant execute on function public.basta_scores(text) to authenticated;

-- Host correction of one player/category cell on the result screen (S5).
-- Locks the room so it cannot race confirmation or the next round; rejects
-- non-host, non-result, confirmed results, unknown players/categories,
-- points outside 0/25/50 and empty answers (locked at zero, S6).
create or replace function basta_set_score(
  p_code text,
  p_player uuid,
  p_category text,
  p_points int
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
  v_answer text;
begin
  if not app_proto_ok() then
    raise exception 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.'
      using errcode = '42501';
  end if;

  select * into r from rooms where id = p_code for update;
  if not found then raise exception 'No existe la sala'; end if;
  if r.host_id is distinct from auth.uid() then
    raise exception 'Solo el host puede cambiar los puntos';
  end if;
  if r.state <> 'result' then
    raise exception 'La partida todavía no termina';
  end if;
  if r.config->'basta_confirmed' = 'true'::jsonb then
    raise exception 'Los resultados ya están confirmados';
  end if;
  if p_points is null or p_points not in (0, 25, 50) then
    raise exception 'Los puntos no son válidos';
  end if;
  if not exists (
    select 1 from players p
    where p.room_code = p_code and p.id = p_player
  ) then
    raise exception 'Ese jugador no está en la sala';
  end if;
  if p_category is null
     or coalesce(jsonb_typeof(r.config->'basta_categories'), '') <> 'array'
     or not coalesce((r.config->'basta_categories') ? p_category, false) then
    raise exception 'Esa categoría no existe en la partida';
  end if;

  select coalesce(a.answers->>p_category, '')
    into v_answer
  from basta_answers a
  where a.room_code = p_code
    and a.player_id = p_player;
  if v_answer is null or btrim(v_answer) = '' then
    raise exception 'Las respuestas vacías se quedan en 0';
  end if;

  insert into basta_score_overrides (room_code, player_id, category, points, updated_at)
  values (p_code, p_player, p_category, p_points, now())
  on conflict (room_code, player_id, category) do update
    set points = excluded.points,
        updated_at = now();
end;
$$;

grant execute on function basta_set_score(text, uuid, text, int) to authenticated;

-- Host confirms the result scores so they lock and the room may start the
-- next round (S6). Merges basta_confirmed into config, preserving every key.
create or replace function basta_confirm_scores(p_code text)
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

  select * into r from rooms where id = p_code for update;
  if not found then raise exception 'No existe la sala'; end if;
  if r.host_id is distinct from auth.uid() then
    raise exception 'Solo el host puede confirmar los resultados';
  end if;
  if r.state <> 'result' then
    raise exception 'La partida todavía no termina';
  end if;

  update rooms
    set config = coalesce(config, '{}'::jsonb)
      || jsonb_build_object('basta_confirmed', true)
  where id = p_code;
end;
$$;

grant execute on function basta_confirm_scores(text) to authenticated;

-- Next round now requires the host to confirm results and clears every
-- round-specific config key, answer row and score override.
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

  select * into r from rooms where id = p_code for update;
  if not found then raise exception 'No existe la sala'; end if;
  if r.host_id is distinct from auth.uid() then
    raise exception 'Solo el host puede iniciar otra ronda';
  end if;
  if r.state <> 'result' then raise exception 'La partida todavía no termina'; end if;
  if r.config->'basta_confirmed' is distinct from 'true'::jsonb then
    raise exception 'Primero confirma los resultados';
  end if;

  update rooms
    set state = 'lobby',
        started_at = null,
        config = coalesce(config, '{}'::jsonb) - 'basta_letter' - 'basta_rolled_at' - 'basta_deadline' - 'basta_confirmed'
  where id = p_code;

  delete from basta_answers where room_code = p_code;
  delete from basta_score_overrides where room_code = p_code;
end;
$$;

grant execute on function basta_next_round(text) to authenticated;

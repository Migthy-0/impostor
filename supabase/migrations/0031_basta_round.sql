-- Basta round: full playable round (S2, S4, S5).
-- The host starts a lobby only after the rolled letter and the shared
-- category sample are valid for the chosen mode (6 fixed for trad, 10 drawn
-- for revoltijo). During playing every player writes only their own answer
-- sheet through basta_answer; the rows live in public.basta_answers, a private
-- table with RLS on, no policy and no client grant (like auction_scores in
-- 0025). The round closes to result automatically in the same call when the
-- last player marks finished. basta_progress only exposes who finished (never
-- answers), and basta_scores computes the points table on the result screen.
--
-- Invariants: same app protocol gate as join_room (0014); basta_start keeps
-- the config untouched and only flips state/started_at; basta_answer never
-- clears an existing finished_at when the player keeps editing; invalid or
-- empty answers score 0 and shared valid normalized answers score 25 each,
-- unique ones 50. Rows die with the room (FK cascade).

-- Replaces basta_start (0030): same gate/host/lobby/letter guards, now also
-- requiring the shared categories to match the mode (basta_mode defaults to
-- trad when missing). Spanish errors otherwise; config is never rewritten.
create or replace function basta_start(p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r rooms;
  v_letter text;
  v_mode text;
  v_categories jsonb;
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

  v_mode := coalesce(nullif(r.config->>'basta_mode', ''), 'trad');
  if v_mode not in ('trad', 'revoltijo') then
    raise exception 'Modo de juego no válido';
  end if;

  v_categories := r.config->'basta_categories';
  if v_categories is null or jsonb_typeof(v_categories) <> 'array' then
    raise exception 'Las categorías de la partida no son válidas';
  end if;
  if jsonb_array_length(v_categories) <> (case when v_mode = 'revoltijo' then 10 else 6 end) then
    raise exception 'Las categorías de la partida no son válidas';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(v_categories) as elem
    where jsonb_typeof(elem) <> 'string'
      or btrim(elem #>> '{}') = ''
  ) then
    raise exception 'Las categorías de la partida no son válidas';
  end if;
  if (
    select count(distinct elem #>> '{}')
    from jsonb_array_elements(v_categories) as elem
  ) <> jsonb_array_length(v_categories) then
    raise exception 'Las categorías de la partida no son válidas';
  end if;

  update rooms
    set state = 'playing',
        started_at = now()
  where id = p_code;
end;
$$;

-- Authenticated players only, like join_room; the host/lobby/letter/
-- category checks are inside.
grant execute on function basta_start(text) to authenticated;

-- One private answer sheet per player and room. No client policies or grants:
-- only the security-definer RPCs below and service_role touch it. Rows die
-- with the room.
create table if not exists public.basta_answers (
  room_code text not null references rooms(id) on delete cascade,
  player_id uuid not null,
  answers jsonb not null default '{}'::jsonb,
  finished_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (room_code, player_id)
);

alter table public.basta_answers enable row level security;
revoke all on public.basta_answers from anon, authenticated;
grant all on public.basta_answers to service_role;

-- Writes auth.uid()'s own sheet while the room is playing. Sanitizes the
-- submitted object (only config.basta_categories keys, trimmed text, non-string
-- becomes '', max 60 chars), upserts the row, keeps finished_at sticky once set
-- and closes the room to result when every player already has a finished row.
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
begin
  if not app_proto_ok() then
    raise exception 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.'
      using errcode = '42501';
  end if;

  select * into r from rooms where id = p_code;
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

  -- Same transaction: when no player in the room lacks a finished answer row,
  -- the round is over. A later edit (p_finished = false) can no longer arrive
  -- because basta_answer only writes while the room is playing.
  if not exists (
    select 1 from players p
    where p.room_code = p_code
      and not exists (
        select 1 from basta_answers a
        where a.room_code = p_code
          and a.player_id = p.id
          and a.finished_at is not null
      )
  ) then
    update rooms set state = 'result' where id = p_code and state = 'playing';
  end if;
end;
$$;

-- Authenticated players only, like join_room; room/playing/player checks are inside.
grant execute on function basta_answer(text, jsonb, boolean) to authenticated;

-- Progress for the room: only player ids and whether their sheet is marked
-- finished. Zero rows outside playing/result and never exposes answers.
create or replace function public.basta_progress(p_code text)
returns table (player_id uuid, finished boolean)
language sql
stable
security definer
set search_path = public
as $$
  select p.id as player_id,
         (a.finished_at is not null) as finished
  from players p
  join rooms r on r.id = p.room_code
  left join basta_answers a
    on a.room_code = p.room_code
   and a.player_id = p.id
  where p.room_code = p_code
    and r.state in ('playing', 'result')
  order by p.joined_at, p.id;
$$;

grant execute on function public.basta_progress(text) to authenticated;

-- Points table: only a player of that room, only on the result screen;
-- otherwise zero rows and never an error (same idea as subasta_scores in 0025).
-- One row per room player per category of config.basta_categories, ordered by
-- name and then config order. An answer is valid only when its normalized text
-- is non-empty and starts with the normalized round letter; valid normalized
-- duplicates shared by 2+ players score 25 each, unique ones 50, invalid 0.
drop function if exists public.basta_scores(text);

create or replace function public.basta_scores(p_code text)
returns table (
  player_id uuid,
  name text,
  category text,
  answer text,
  points int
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
    case
      when not v.valid then 0
      when coalesce(cnt.n, 0) >= 2 then 25
      else 50
    end::int as points
  from validity v
  left join counts cnt
    on cnt.category = v.category
   and cnt.norm_answer = v.norm_answer
  order by v.name, v.player_id, v.cat_ord;
$$;

grant execute on function public.basta_scores(text) to authenticated;

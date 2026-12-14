-- Private AI scores of the Subasta catalog (S8).
-- The AI judges every catalog item 0.0-10.0 on the five criteria of Ale's
-- skill: Aura, Trayectoria e Historia, Utilidad Real / Práctica, Química /
-- Escenas y Comedia, Legado / Impacto. They stay private for the whole game:
-- rooms.config is readable by everyone in the room, so the scores live in
-- this table instead. They are revealed only on the end screen, through the
-- subasta_scores RPC, and there are no sums, ranking or computed winner.
--
-- Like round_banks (0023): RLS on with NO policy and no grant for anon /
-- authenticated. Only the edge function (service_role) writes it, and the
-- security-definer RPC below is the only way a client reads it.
-- The rows die with the room (FK cascade).

create table if not exists public.auction_scores (
  room_code text not null references rooms(id) on delete cascade,
  name text not null,
  aura numeric(3,1),
  trayectoria numeric(3,1),
  utilidad numeric(3,1),
  quimica numeric(3,1),
  legado numeric(3,1),
  primary key (room_code, name)
);

alter table public.auction_scores enable row level security;
revoke all on public.auction_scores from anon, authenticated;
grant all on public.auction_scores to service_role;

-- The only read path: a player of that room, and only once the game reached
-- its result screen. Anything else (other rooms, a guest that is not a
-- player, the lobby, a room still playing) returns zero rows — never an
-- error, so the client can just show its empty state.
drop function if exists public.subasta_scores(text);

create or replace function public.subasta_scores(p_code text)
returns table (
  name text,
  aura numeric,
  trayectoria numeric,
  utilidad numeric,
  quimica numeric,
  legado numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select s.name, s.aura, s.trayectoria, s.utilidad, s.quimica, s.legado
  from auction_scores s
  join rooms r on r.id = s.room_code
  where s.room_code = p_code
    and r.state = 'result'
    and exists (
      select 1
      from players p
      where p.room_code = p_code
        and p.id = auth.uid()
    )
  order by s.name;
$$;

grant execute on function public.subasta_scores(text) to authenticated, anon;

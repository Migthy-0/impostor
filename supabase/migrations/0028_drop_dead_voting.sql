-- Migration 0028: remove the dead in-app voting schema and ready marks
-- (Impostor v2.9.0, fully unreferenced since v2.10.1).
--
-- Rationale: since v2.9.0 Impostor voting happens IRL and the host reveals
-- the impostor(s) and word with round-action 'reveal'. The PWA no longer
-- ships the vote screen, and v2.10.1 removed the last legacy references
-- (cast-vote, start-round's votes/ready_at resets and round-action's legacy
-- next-vote/continue actions), so public.votes, its RLS policies/index/
-- publication entry, the vote_ready RPC and players.ready_at have no client
-- or server flow left. cleanup_stale_data(), join_room() and the Subasta
-- functions never reference votes, vote_ready or ready_at; vote_ready was
-- the only function body that referenced ready_at, and it is dropped below,
-- so no live function needs a create-or-replace rewrite.
--
-- Exact dropped objects (all guarded so applying this migration twice is safe):
--   * publication membership: public.votes in publication supabase_realtime
--   * RLS policies on public.votes: "own vote insert", "own vote read"
--   * index public.votes_room_code_idx on public.votes(room_code)
--   * table public.votes (its primary key, room FK, RLS flag and the grants
--     from 0003 are removed with the table)
--   * RPC function public.vote_ready(text)
--   * column public.players.ready_at (its old ready marks are discarded)
--
-- IRREVERSIBLE for vote data: dropping public.votes permanently deletes every
-- stored ballot, and dropping players.ready_at discards every old ready mark.
-- Rollback only recreates EMPTY structures; it cannot restore any rows:
--   alter table public.players add column if not exists ready_at timestamptz;
--   create table if not exists public.votes (
--     room_code text not null references public.rooms(id) on delete cascade,
--     voter uuid not null,
--     target uuid not null,
--     created_at timestamptz not null default now(),
--     primary key (room_code, voter)
--   );
--   alter table public.votes enable row level security;
--   create policy "own vote insert" on public.votes for insert
--     with check (auth.uid() = voter);
--   create policy "own vote read" on public.votes for select
--     using (auth.uid() = voter);
--   create index if not exists votes_room_code_idx on public.votes (room_code);
--   grant select, insert on public.votes to authenticated;
--   grant all on public.votes to service_role;
--   alter publication supabase_realtime add table public.votes;
--   create or replace function public.vote_ready(p_code text)
--   returns json
--   language plpgsql
--   security definer
--   set search_path = public
--   as $$
--   declare
--     me uuid := auth.uid();
--     room rooms%rowtype;
--     gone jsonb;
--     alive_count int;
--     ready_count int;
--     seconds int;
--     deadline bigint;
--   begin
--     if me is null then raise exception 'not signed in'; end if;
--     select * into room from rooms where id = p_code for update;
--     if not found then raise exception 'room not found'; end if;
--     if room.state <> 'playing' then raise exception 'the round is not running'; end if;
--     if not exists (select 1 from players where room_code = p_code and id = me) then
--       raise exception 'not a player in this room';
--     end if;
--     gone := coalesce(room.config -> 'eliminated', '[]'::jsonb);
--     if gone ? me::text then raise exception 'you were eliminated from this game'; end if;
--     update players set ready_at = now() where room_code = p_code and id = me;
--     select count(*) into alive_count from players
--       where room_code = p_code and not (gone ? id::text);
--     select count(*) into ready_count from players
--       where room_code = p_code and ready_at is not null and not (gone ? id::text);
--     if room.config ->> 'vote_deadline' is null and ready_count >= alive_count then
--       seconds := coalesce((room.config ->> 'vote_seconds')::int, 25);
--       deadline := (extract(epoch from now()) * 1000)::bigint + seconds * 1000;
--       update rooms
--         set config = room.config || jsonb_build_object('vote_deadline', deadline)
--         where id = p_code;
--       return json_build_object('ready', ready_count, 'of', alive_count, 'deadline', deadline);
--     end if;
--     return json_build_object(
--       'ready', ready_count,
--       'of', alive_count,
--       'deadline', room.config ->> 'vote_deadline'
--     );
--   end;
--   $$;
--   revoke all on function public.vote_ready(text) from public;
--   grant execute on function public.vote_ready(text) to authenticated;
--
-- NOTE for old clients: a tab still open on the legacy vote screen will error
-- as soon as it tries to vote after this migration runs (cast-vote and the
-- vote_ready RPC are gone); reloading the app picks up the IRL host-reveal
-- flow.

-- Remove the realtime publication entry before dropping the table.
do $$
begin
  if exists (select 1 from pg_publication_tables
             where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'votes') then
    alter publication supabase_realtime drop table public.votes;
  end if;
end $$;

-- Guard the policy drops because DROP POLICY has no IF EXISTS protection when
-- the table itself is already gone (second run).
do $$
begin
  if to_regclass('public.votes') is not null then
    drop policy if exists "own vote insert" on public.votes;
    drop policy if exists "own vote read" on public.votes;
  end if;
end $$;

drop index if exists public.votes_room_code_idx;

drop table if exists public.votes;

drop function if exists public.vote_ready(text);

alter table public.players drop column if exists ready_at;

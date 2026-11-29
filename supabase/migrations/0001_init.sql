-- Impostor PWA initial schema
-- Rooms hold public state; hands are private per player (RLS).

create table rooms (
  id text primary key,                       -- 4-letter code
  host_id uuid not null,
  state text not null default 'lobby',       -- lobby|starting|playing|voting|result
  config jsonb not null default '{}',        -- { category, impostors }
  players jsonb not null default '[]',       -- [{ id, name }] public list
  started_at timestamptz,
  created_at timestamptz not null default now()
);

create table hands (
  room_code text not null references rooms(id) on delete cascade,
  player_id uuid not null,
  word text not null,
  is_impostor boolean not null default false,
  primary key (room_code, player_id)
);

create table votes (
  room_code text not null references rooms(id) on delete cascade,
  voter uuid not null,
  target uuid not null,
  created_at timestamptz not null default now(),
  primary key (room_code, voter)
);

-- Anonymous auth: each device is its own user.
alter table rooms enable row level security;
alter table hands enable row level security;
alter table votes enable row level security;

-- Rooms: anyone may read (lobby), only the host may update.
create policy "rooms readable" on rooms for select using (true);
create policy "host updates room" on rooms for update
  using (auth.uid() = host_id) with check (auth.uid() = host_id);
create policy "host creates room" on rooms for insert
  with check (auth.uid() = host_id);

-- Hands: a player reads ONLY their own card. Never anyone else's.
create policy "own hand only" on hands for select
  using (auth.uid() = player_id);

-- Votes: you may cast and read only your own vote; the tally is computed
-- server-side (Edge Function) and written back to rooms.state / rooms.config.
create policy "own vote insert" on votes for insert
  with check (auth.uid() = voter);
create policy "own vote read" on votes for select
  using (auth.uid() = voter);

create index on votes (room_code);

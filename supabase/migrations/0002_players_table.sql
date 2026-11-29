-- Players as a real table so joiners can insert themselves (rooms.players
-- jsonb is only host-writable, which blocks the join flow).

create table players (
  room_code text not null references rooms(id) on delete cascade,
  id uuid not null,
  name text not null,
  joined_at timestamptz not null default now(),
  primary key (room_code, id)
);

alter table players enable row level security;

create policy "joiner inserts self" on players for insert
  with check (auth.uid() = id);
create policy "players readable" on players for select using (true);
create policy "player leaves" on players for delete
  using (auth.uid() = id);

-- Drop the now-unused jsonb column.
alter table rooms drop column players;

create index on players (room_code);

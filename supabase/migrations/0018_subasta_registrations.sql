-- Subasta: per-item registration proposals and confirmations.
-- Any player PROPOSES "{winner} for {price}"; every player CONFIRMS the same
-- proposal; the item only resolves when every active player confirms a
-- proposal with the SAME winner+price (consensus), else the host re-asks.
-- Rows are per (room, item index): a new item overwrites old rows.

create table subasta_registrations (
  room_code text not null references rooms(id) on delete cascade,
  item_index int not null,
  player_id uuid not null,
  winner_id uuid not null,
  price int not null,
  confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (room_code, item_index, player_id)
);

alter table subasta_registrations enable row level security;

-- Everyone in the game reads proposals; everyone writes their own row.
create policy "registrations readable" on subasta_registrations
  for select using (true);
create policy "player writes own registration" on subasta_registrations
  for insert with check (auth.uid() = player_id);
create policy "player updates own registration" on subasta_registrations
  for update using (auth.uid() = player_id)
  with check (auth.uid() = player_id);

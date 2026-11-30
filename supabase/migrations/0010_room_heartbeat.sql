-- A room is only joinable while its host is actually there. Closing the tab
-- never ran the "leave" action, so abandoned rooms kept showing up in the
-- public list and joiners landed in a room nobody was running.
alter table rooms add column if not exists last_seen timestamptz not null default now();

-- The public list reads exactly this shape: live, public, lobby rooms.
create index if not exists rooms_live_public_idx
  on rooms (is_public, state, last_seen desc);

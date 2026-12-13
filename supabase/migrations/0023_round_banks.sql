-- Private bank of AI-generated characters for a custom category.
-- One AI request fills it (4 per player); later rounds and word changes draw
-- from it. It lives outside rooms.config on purpose: rooms are readable by
-- everyone in the room, and future words must stay secret.
-- RLS is on with NO policy and no grant for anon/authenticated: only the
-- edge function (service_role) can read or write it.

create table if not exists round_banks (
  room_code text primary key references rooms(id) on delete cascade,
  bank_key text not null,
  items jsonb not null default '[]',
  updated_at timestamptz not null default now()
);

alter table round_banks enable row level security;
revoke all on public.round_banks from anon, authenticated;
grant all on public.round_banks to service_role;

-- The AI's short comment for the character; only crew hands carry it (the
-- existing "own hand only" RLS policy already limits who can read it).
alter table hands add column if not exists hint text;

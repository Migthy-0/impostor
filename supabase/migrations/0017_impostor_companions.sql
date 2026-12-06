-- Names of the other impostors, written by start-round only for impostors.
-- The existing RLS policy ("own hand only") already limits who can read it.
alter table hands add column if not exists companions text[] not null default '{}';

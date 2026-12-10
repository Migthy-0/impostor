-- The subasta-game realtime channel subscribes to BOTH `rooms` and
-- `subasta_registrations` on a single channel. A table that is missing from
-- the `supabase_realtime` publication makes the WHOLE channel deliver no
-- events (the `rooms` filter included), which silently breaks registration
-- consensus, item advancement, and host-leave detection.
alter publication supabase_realtime add table public.subasta_registrations;

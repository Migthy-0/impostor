-- Hourly housekeeping so stale rooms and unused anonymous identities don't pile up.
create extension if not exists pg_cron;

select cron.schedule(
  'cleanup-stale-data',
  '7 * * * *', -- once an hour, off the top of the hour
  $$select public.cleanup_stale_data();$$
);

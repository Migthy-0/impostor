-- Housekeeping: rooms and anonymous identities never expired, so closed tabs
-- left joinable-looking rooms behind and every test device added a permanent
-- anonymous user.
create or replace function public.cleanup_stale_data()
returns table (rooms_deleted bigint, users_deleted bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  gone_rooms bigint;
  gone_users bigint;
begin
  with gone as (
    delete from public.rooms
    where (state = 'lobby' and last_seen < now() - interval '15 minutes')
       or (state in ('playing', 'result') and last_seen < now() - interval '3 hours')
    returning 1
  )
  select count(*) into gone_rooms from gone;

  -- An anonymous identity is disposable once nothing references it.
  with gone as (
    delete from auth.users au
    where au.is_anonymous
      and au.created_at < now() - interval '1 day'
      and not exists (select 1 from public.players p where p.id = au.id)
    returning 1
  )
  select count(*) into gone_users from gone;

  return query select gone_rooms, gone_users;
end;
$$;

-- Maintenance only: no client may call it.
revoke all on function public.cleanup_stale_data() from public, anon, authenticated;
grant execute on function public.cleanup_stale_data() to service_role;

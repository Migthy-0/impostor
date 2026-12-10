-- Abandoned rooms in 'playing'/'result' used to linger for 3 hours; players\n-- rejoining after a break found zombie games. Tighten to 1 hour (lobby stays\n-- at 15 minutes). Body otherwise identical to 0011_cleanup_stale_data.sql.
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
       or (state in ('playing', 'result') and last_seen < now() - interval '1 hour')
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

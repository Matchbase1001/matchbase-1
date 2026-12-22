-- Rate limits shared by every server instance.
--
-- The site runs as many short-lived server copies, each with its own memory,
-- so an in-memory counter let a bot spread requests across copies. Counts now
-- live here. Keys are hashed by the app (no raw emails or IP addresses).

create table if not exists public.rate_limit_hits (
  key text primary key,
  window_started_at timestamptz not null,
  hits integer not null
);

alter table public.rate_limit_hits enable row level security;
revoke all on public.rate_limit_hits from anon, authenticated;

-- Counts one hit for p_key and says whether it is still within p_limit for the
-- current p_window_seconds window. Old rows are cleared now and then.
create or replace function public.hit_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hits integer;
  v_window interval := make_interval(secs => greatest(p_window_seconds, 1));
begin
  insert into public.rate_limit_hits as r (key, window_started_at, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
    set hits = case when r.window_started_at < now() - v_window then 1 else r.hits + 1 end,
        window_started_at = case when r.window_started_at < now() - v_window then now() else r.window_started_at end
  returning hits into v_hits;

  if random() < 0.01 then
    delete from public.rate_limit_hits where window_started_at < now() - interval '1 day';
  end if;

  return v_hits <= p_limit;
end;
$$;

revoke all on function public.hit_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, integer, integer) to service_role;

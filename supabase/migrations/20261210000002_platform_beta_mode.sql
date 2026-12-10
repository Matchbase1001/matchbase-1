-- One platform-wide switch for unfinished areas. Off until an admin turns it on.
-- The server reads and writes this with the service role after the portal admin check.
-- Visitors never update it directly.

create table if not exists public.platform_settings (
  id text primary key,
  beta_mode boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (id, beta_mode)
values ('default', false)
on conflict (id) do nothing;

alter table public.platform_settings enable row level security;

revoke all on table public.platform_settings from anon, authenticated;
grant all privileges on table public.platform_settings to service_role;

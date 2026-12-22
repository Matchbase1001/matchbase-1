-- Clock-in locations and payroll exports.
--
-- 1. A workplace can carry a centre point and a radius. Clock in and clock out
--    are only accepted inside that circle (checked in the app, see
--    src/lib/workforce/geofence.ts). The phone's position at each punch is kept
--    in attendance_events.metadata as evidence.
-- 2. Employees keep the IDs they have in outside payroll systems (Xero,
--    Employment Hero, MYOB), and imported staff are linked to their account by
--    email the first time they sign in.
-- 3. Payroll exports: per-organisation settings for each payroll system, the
--    Xero sign-in tokens (server only), and a log of every export and push.

-- 1. Workplace locations --------------------------------------------------------
alter table public.org_workplaces
  add column if not exists latitude double precision check (latitude between -90 and 90),
  add column if not exists longitude double precision check (longitude between -180 and 180),
  add column if not exists geofence_radius_m integer check (geofence_radius_m between 50 and 5000);

grant update (latitude, longitude, geofence_radius_m) on public.org_workplaces to authenticated;

-- 2. Employees ------------------------------------------------------------------
alter table public.employees
  add column if not exists payroll_ids jsonb not null default '{}'::jsonb,
  add column if not exists claim_by_email boolean not null default false;

create index if not exists employees_claim_email_idx
  on public.employees (lower(email)) where claim_by_email and user_id is null;

-- 3. Payroll exports --------------------------------------------------------------
create table if not exists public.payroll_integrations (
  org_id text not null references public.organisations (id) on delete cascade,
  provider text not null check (provider in ('xero', 'employment_hero', 'myob', 'generic')),
  settings jsonb not null default '{}'::jsonb,
  connected_tenant_id text,
  connected_tenant_name text,
  connected_at timestamptz,
  connected_by uuid,
  updated_at timestamptz not null default now(),
  primary key (org_id, provider)
);

-- OAuth tokens. Encrypted by the app; no role but the service role can read them.
create table if not exists public.payroll_integration_secrets (
  org_id text not null references public.organisations (id) on delete cascade,
  provider text not null,
  encrypted_tokens text not null,
  expires_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (org_id, provider)
);

create table if not exists public.payroll_exports (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  provider text not null check (provider in ('xero', 'employment_hero', 'myob', 'generic')),
  period_start date not null,
  period_end date not null,
  status text not null default 'created' check (status in ('created', 'pushing', 'completed', 'partial', 'failed')),
  employee_count integer not null default 0,
  total_minutes integer not null default 0,
  file_name text,
  summary jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check (period_end >= period_start)
);
create index if not exists payroll_exports_org_idx on public.payroll_exports (org_id, created_at desc);

create table if not exists public.payroll_export_items (
  id text primary key default gen_random_uuid()::text,
  export_id text not null references public.payroll_exports (id) on delete cascade,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  external_employee_id text,
  external_ref text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'approved', 'skipped', 'failed')),
  minutes integer not null default 0,
  error text,
  updated_at timestamptz not null default now(),
  unique (export_id, employee_id)
);
create index if not exists payroll_export_items_export_idx on public.payroll_export_items (export_id, status);

alter table public.payroll_integrations enable row level security;
alter table public.payroll_integration_secrets enable row level security;
alter table public.payroll_exports enable row level security;
alter table public.payroll_export_items enable row level security;

-- Reads for people who can see payroll. Every write goes through the server
-- (service role) after the app has checked the same permission.
grant select on public.payroll_integrations, public.payroll_exports, public.payroll_export_items to authenticated;
revoke all on public.payroll_integration_secrets from anon, authenticated;

drop policy if exists payroll_integrations_read on public.payroll_integrations;
create policy payroll_integrations_read on public.payroll_integrations for select to authenticated
  using (app.has_permission(org_id, 'payroll:view'));
drop policy if exists payroll_exports_read on public.payroll_exports;
create policy payroll_exports_read on public.payroll_exports for select to authenticated
  using (app.has_permission(org_id, 'payroll:view'));
drop policy if exists payroll_export_items_read on public.payroll_export_items;
create policy payroll_export_items_read on public.payroll_export_items for select to authenticated
  using (app.has_permission(org_id, 'payroll:view'));

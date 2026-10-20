-- Workforce, recruitment handoff, employment and native payroll (additive).
-- Demo runtime uses the same shapes in src/lib/domain/workforce.ts.
-- Live payroll/signing/ABA/STP remain gated: see docs/PAYROLL_COMPLIANCE_REGISTER.md.

-- Permission helpers mirror src/lib/access/permissions.ts (parity-tested).
create or replace function app.role_permissions(r public.org_role) returns text[]
language sql immutable set search_path = '' as $$
  select case r
    when 'owner' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'scenarios:apply','marketplace:search','marketplace:invite','import:run','export:run',
      'analytics:view','team:manage','locations:assign','billing:manage','settings:manage',
      'roster:view','roster:edit','roster:publish','requests:submit','requests:approve','offers:issue','contracts:issue',
      'employees:view','onboarding:review','timesheets:approve','payroll:view','payroll:manage_data','payroll:calculate','payroll:approve','payroll:export_aba','payroll:report']
    when 'admin' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'scenarios:apply','marketplace:search','marketplace:invite','import:run','export:run',
      'analytics:view','team:manage','locations:assign','settings:manage',
      'roster:view','roster:edit','roster:publish','requests:submit','requests:approve','offers:issue','contracts:issue',
      'employees:view','onboarding:review','timesheets:approve','payroll:view','payroll:manage_data','payroll:calculate','payroll:approve','payroll:export_aba','payroll:report']
    when 'recruiter' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'marketplace:search','marketplace:invite','import:run','export:run','analytics:view',
      'roster:view','roster:edit','requests:submit','offers:issue','contracts:issue','employees:view']
    when 'hiring_manager' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
      'interviews:manage','scenarios:run','analytics:view','roster:view','requests:submit','employees:view','timesheets:approve']
  end
$$;

create table public.employees (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  candidate_id text references public.candidates (id) on delete set null,
  source_offer_id text,
  source_application_id text,
  full_name text not null,
  email text not null,
  workplace_ids text[] not null default '{}',
  role_title text not null default '',
  skills text[] not null default '{}',
  qualifications jsonb not null default '[]',
  employment_types text[] not null default '{}',
  start_date date not null,
  end_date date,
  status text not null default 'pending' check (status in ('pending','onboarding','active','inactive','ended')),
  availability jsonb,
  leave jsonb not null default '[]',
  max_weekly_hours integer,
  rules_verified boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, source_offer_id)
);
create index employees_org_idx on public.employees (org_id, status);

create table public.shift_demands (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  workplace_id text not null,
  workplace_label text not null default '',
  role_title text not null,
  required_skills text[] not null default '{}',
  preferred_skills text[] not null default '{}',
  required_qualifications text[] not null default '{}',
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  timezone text not null default 'Australia/Sydney',
  required_headcount integer not null check (required_headcount between 1 and 500),
  breaks jsonb not null default '[]',
  status text not null default 'draft' check (status in ('draft','published','cancelled','completed')),
  revision integer not null default 1,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shift_demands_org_idx on public.shift_demands (org_id, starts_at);

create table public.shift_assignments (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  shift_id text not null references public.shift_demands (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  status text not null default 'proposed' check (status in ('proposed','accepted','confirmed','declined','withdrawn')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shift_id, employee_id)
);

create table public.recruitment_requests (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  gap_shift_ids text[] not null default '{}',
  workplace_id text not null,
  workplace_label text not null default '',
  role_title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null default 'Australia/Sydney',
  required_headcount integer not null check (required_headcount between 1 and 500),
  employment_types text[] not null default '{}',
  intended_start_date date not null,
  budget_cents bigint,
  internal_review_summary text not null default '',
  justification text not null default '',
  status text not null default 'draft' check (status in ('draft','submitted','approved','rejected','recruiting','filled','closed','cancelled')),
  submitted_by uuid references public.profiles (id),
  approved_by uuid references public.profiles (id),
  same_approver_exception boolean not null default false,
  job_id text references public.jobs (id) on delete set null,
  idempotency_key text not null,
  revisions jsonb not null default '[]',
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, idempotency_key)
);

create table public.offers (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  application_id text not null references public.applications (id) on delete cascade,
  job_id text not null references public.jobs (id) on delete cascade,
  request_id text references public.recruitment_requests (id) on delete set null,
  revision integer not null default 1,
  status text not null default 'draft' check (status in ('draft','issued','accepted','declined','withdrawn','expired')),
  terms jsonb not null default '{}',
  expires_at timestamptz not null,
  issued_by uuid references public.profiles (id),
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (application_id, revision)
);

create table public.contracts (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  offer_id text not null references public.offers (id) on delete cascade,
  offer_revision integer not null,
  employee_id text references public.employees (id) on delete set null,
  template_id text not null,
  template_version integer not null default 1,
  template_status text not null default 'drafted' check (template_status in ('drafted','reviewed')),
  legal_entity text not null default '',
  content text not null,
  content_hash text not null,
  status text not null default 'draft' check (status in ('draft','issued','signed','declined','revoked')),
  signatures jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (offer_id, offer_revision)
);

create table public.onboarding_tasks (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  kind text not null,
  label text not null,
  status text not null default 'not_started' check (status in ('not_started','submitted','needs_changes','reviewed','blocked')),
  provenance text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, kind)
);

-- Status/masked references only. Raw TFN/bank/super numbers must never be
-- stored in this table from the demo/plaintext runtime; production collection
-- requires encrypted restricted storage (see compliance register).
create table public.payroll_profiles (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null unique references public.employees (id) on delete cascade,
  tax_declaration_status text not null default 'missing' check (tax_declaration_status in ('missing','provided_synthetic','verified')),
  bank_status text not null default 'missing' check (bank_status in ('missing','provided_synthetic','verified')),
  super_status text not null default 'missing' check (super_status in ('missing','provided_synthetic','verified')),
  classification text,
  pay_schedule_id text,
  bank_masked text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.pay_schedules (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  label text not null,
  frequency text not null check (frequency in ('weekly','fortnightly','monthly')),
  pay_day text not null default '',
  created_at timestamptz not null default now()
);

create table public.rule_packs (
  id text primary key,
  label text not null,
  status text not null check (status in ('synthetic','reviewed')),
  effective_from date not null,
  effective_to date,
  currency text not null default 'AUD',
  base_hourly_cents bigint not null,
  penalty_bps_by_weekday integer[] not null,
  weekly_ordinary_minutes integer not null,
  overtime_multiplier_bps integer not null,
  withholding_bps integer not null,
  super_bps integer not null,
  provenance text not null default '',
  reviewed_by text,
  created_at timestamptz not null default now()
);

create table public.timesheets (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  shift_id text references public.shift_demands (id) on delete set null,
  workplace_label text not null default '',
  role_title text not null default '',
  timezone text not null default 'Australia/Sydney',
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  breaks jsonb not null default '[]',
  status text not null default 'draft' check (status in ('draft','submitted','approved','returned')),
  revision integer not null default 1,
  submitted_by uuid references public.profiles (id),
  approved_by uuid references public.profiles (id),
  return_reason text,
  consumed_by_pay_run_id text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.pay_runs (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  period_starts_at timestamptz not null,
  period_ends_at timestamptz not null,
  pay_date date not null,
  status text not null default 'draft' check (status in ('draft','calculated','approved','finalised','reversed')),
  synthetic boolean not null default true,
  rule_pack_id text not null references public.rule_packs (id),
  input_snapshot jsonb not null default '[]',
  lines_by_employee jsonb not null default '[]',
  totals jsonb not null default '{}',
  approved_by uuid references public.profiles (id),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index timesheets_single_consumption on public.timesheets (consumed_by_pay_run_id, id) where consumed_by_pay_run_id is not null;

create table public.payslips (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  pay_run_id text not null references public.pay_runs (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  synthetic boolean not null default true,
  lines jsonb not null default '[]',
  gross_cents bigint not null default 0,
  tax_cents bigint not null default 0,
  super_cents bigint not null default 0,
  net_cents bigint not null default 0,
  created_at timestamptz not null default now(),
  unique (pay_run_id, employee_id)
);

create table public.aba_exports (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  pay_run_id text not null references public.pay_runs (id) on delete cascade,
  content_hash text not null,
  total_cents bigint not null,
  record_count integer not null,
  actor_id uuid references public.profiles (id),
  external_status text not null default 'exported' check (external_status in ('exported','uploaded_processing','confirmed_paid','rejected','reconciled')),
  downloads jsonb not null default '[]',
  created_at timestamptz not null default now()
);

create table public.outbox_events (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  type text not null,
  summary text not null,
  delivery text not null default 'in_app_only' check (delivery in ('in_app_only','blocked_no_provider')),
  attempts integer not null default 0,
  created_at timestamptz not null default now()
);

-- RLS: org members read their org's workforce rows; sensitive writes require
-- the matching permission. Employees read only their own employment rows.
do $$
declare t text;
begin
  foreach t in array array['employees','shift_demands','shift_assignments','recruitment_requests','offers','contracts','onboarding_tasks','payroll_profiles','pay_schedules','timesheets','pay_runs','payslips','aba_exports','outbox_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (exists (select 1 from public.org_members m where m.org_id = %I.org_id and m.user_id = (select auth.uid())))', t || '_org_read', t, t);
  end loop;
end $$;

create policy employees_self_read on public.employees for select to authenticated
  using (user_id = (select auth.uid()));
create policy payslips_self_read on public.payslips for select to authenticated
  using (exists (select 1 from public.employees e where e.id = payslips.employee_id and e.user_id = (select auth.uid())));
create policy timesheets_self_read on public.timesheets for select to authenticated
  using (exists (select 1 from public.employees e where e.id = timesheets.employee_id and e.user_id = (select auth.uid())));

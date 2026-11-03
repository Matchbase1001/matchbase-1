-- Production workforce ops: attendance, schedule templates, swaps, imports,
-- offboarding, payment and STP submission tracking. Additive — creates tables
-- only if missing. RLS uses app.has_permission mirroring existing patterns.

create table if not exists public.attendance_events (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  kind text not null check (kind in ('clock_in','clock_out','break_start','break_end')),
  client_op_id text not null,
  device_at timestamptz not null,
  server_received_at timestamptz not null default now(),
  workplace_id text,
  shift_assignment_id text references public.shift_assignments (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (org_id, client_op_id)
);
create index if not exists attendance_events_org_employee_idx on public.attendance_events (org_id, employee_id, device_at);

create table if not exists public.attendance_corrections (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  target_event_id text references public.attendance_events (id) on delete set null,
  timesheet_id text references public.timesheets (id) on delete set null,
  reason text not null default '',
  proposed_starts_at timestamptz,
  proposed_ends_at timestamptz,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  actor_user_id uuid references public.profiles (id),
  reviewer_user_id uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists attendance_corrections_org_status_idx on public.attendance_corrections (org_id, status);

create table if not exists public.schedule_templates (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  label text not null,
  workplace_id text,
  role_title text not null default '',
  pattern jsonb not null default '{}'::jsonb,
  breaks jsonb not null default '[]'::jsonb,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists schedule_templates_org_idx on public.schedule_templates (org_id);

create table if not exists public.shift_swap_requests (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  from_assignment_id text not null references public.shift_assignments (id) on delete cascade,
  to_employee_id text references public.employees (id) on delete set null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled','expired')),
  reason text not null default '',
  expires_at timestamptz,
  approved_by uuid references public.profiles (id),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shift_swap_requests_org_status_idx on public.shift_swap_requests (org_id, status);

create table if not exists public.employee_import_batches (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  filename text not null default '',
  status text not null default 'pending' check (status in ('pending','processing','completed','failed')),
  totals jsonb not null default '{}'::jsonb,
  errors jsonb not null default '[]'::jsonb,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index if not exists employee_import_batches_org_idx on public.employee_import_batches (org_id, created_at desc);

create table if not exists public.offboarding_cases (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  effective_end_date date not null,
  reason text not null default '',
  checklist jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open','in_progress','completed','cancelled')),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists offboarding_cases_org_status_idx on public.offboarding_cases (org_id, status);

create table if not exists public.payment_submissions (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  pay_run_id text not null references public.pay_runs (id) on delete cascade,
  provider text not null default '',
  idempotency_key text not null,
  status text not null default 'pending' check (status in ('pending','submitted','succeeded','failed')),
  provider_ref text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (idempotency_key)
);
create index if not exists payment_submissions_org_pay_run_idx on public.payment_submissions (org_id, pay_run_id);

create table if not exists public.stp_submissions (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  pay_run_id text not null references public.pay_runs (id) on delete cascade,
  kind text not null check (kind in ('update','final')),
  idempotency_key text not null,
  status text not null default 'pending' check (status in ('pending','submitted','accepted','rejected','failed')),
  provider_ref text,
  response jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (idempotency_key)
);
create index if not exists stp_submissions_org_pay_run_idx on public.stp_submissions (org_id, pay_run_id);

-- RLS: enable, revoke anon, grant authenticated, org-scoped policies.
do $$
declare
  t text;
begin
  foreach t in array array[
    'attendance_events',
    'attendance_corrections',
    'schedule_templates',
    'shift_swap_requests',
    'employee_import_batches',
    'offboarding_cases',
    'payment_submissions',
    'stp_submissions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Attendance events: org members read; self (employee) read; punches via timesheets:create or self.
create policy attendance_events_org_read on public.attendance_events for select to authenticated
  using (exists (select 1 from public.org_members m where m.org_id = attendance_events.org_id and m.user_id = (select auth.uid())));
create policy attendance_events_self_read on public.attendance_events for select to authenticated
  using (exists (select 1 from public.employees e where e.id = attendance_events.employee_id and e.user_id = (select auth.uid())));
create policy attendance_events_insert on public.attendance_events for insert to authenticated
  with check (
    app.has_permission(org_id, 'timesheets:create')
    or exists (select 1 from public.employees e where e.id = employee_id and e.user_id = (select auth.uid()) and e.org_id = org_id)
  );

-- Attendance corrections
create policy attendance_corrections_org_read on public.attendance_corrections for select to authenticated
  using (exists (select 1 from public.org_members m where m.org_id = attendance_corrections.org_id and m.user_id = (select auth.uid())));
create policy attendance_corrections_self_read on public.attendance_corrections for select to authenticated
  using (exists (select 1 from public.employees e where e.id = attendance_corrections.employee_id and e.user_id = (select auth.uid())));
create policy attendance_corrections_insert on public.attendance_corrections for insert to authenticated
  with check (
    app.has_permission(org_id, 'timesheets:create')
    or exists (select 1 from public.employees e where e.id = employee_id and e.user_id = (select auth.uid()) and e.org_id = org_id)
  );
create policy attendance_corrections_update on public.attendance_corrections for update to authenticated
  using (app.has_permission(org_id, 'timesheets:approve'))
  with check (app.has_permission(org_id, 'timesheets:approve'));

-- Schedule templates
create policy schedule_templates_org_read on public.schedule_templates for select to authenticated
  using (exists (select 1 from public.org_members m where m.org_id = schedule_templates.org_id and m.user_id = (select auth.uid())));
create policy schedule_templates_insert on public.schedule_templates for insert to authenticated
  with check (app.has_permission(org_id, 'roster:edit'));
create policy schedule_templates_update on public.schedule_templates for update to authenticated
  using (app.has_permission(org_id, 'roster:edit'))
  with check (app.has_permission(org_id, 'roster:edit'));
create policy schedule_templates_delete on public.schedule_templates for delete to authenticated
  using (app.has_permission(org_id, 'roster:edit'));

-- Shift swap requests
create policy shift_swap_requests_org_read on public.shift_swap_requests for select to authenticated
  using (exists (select 1 from public.org_members m where m.org_id = shift_swap_requests.org_id and m.user_id = (select auth.uid())));
create policy shift_swap_requests_insert on public.shift_swap_requests for insert to authenticated
  with check (
    app.has_permission(org_id, 'roster:edit')
    or app.has_permission(org_id, 'requests:submit')
  );
create policy shift_swap_requests_update on public.shift_swap_requests for update to authenticated
  using (app.has_permission(org_id, 'roster:edit') or app.has_permission(org_id, 'requests:approve'))
  with check (app.has_permission(org_id, 'roster:edit') or app.has_permission(org_id, 'requests:approve'));

-- Employee import batches
create policy employee_import_batches_org_read on public.employee_import_batches for select to authenticated
  using (app.has_permission(org_id, 'import:run') or app.has_permission(org_id, 'employees:view'));
create policy employee_import_batches_insert on public.employee_import_batches for insert to authenticated
  with check (app.has_permission(org_id, 'import:run') or app.has_permission(org_id, 'employees:edit'));
create policy employee_import_batches_update on public.employee_import_batches for update to authenticated
  using (app.has_permission(org_id, 'import:run') or app.has_permission(org_id, 'employees:edit'))
  with check (app.has_permission(org_id, 'import:run') or app.has_permission(org_id, 'employees:edit'));

-- Offboarding cases
create policy offboarding_cases_org_read on public.offboarding_cases for select to authenticated
  using (app.has_permission(org_id, 'employees:view') or app.has_permission(org_id, 'employees:offboard'));
create policy offboarding_cases_insert on public.offboarding_cases for insert to authenticated
  with check (app.has_permission(org_id, 'employees:offboard'));
create policy offboarding_cases_update on public.offboarding_cases for update to authenticated
  using (app.has_permission(org_id, 'employees:offboard'))
  with check (app.has_permission(org_id, 'employees:offboard'));

-- Payment submissions (payroll)
create policy payment_submissions_org_read on public.payment_submissions for select to authenticated
  using (app.has_permission(org_id, 'payroll:view') or app.has_permission(org_id, 'payroll:approve'));
create policy payment_submissions_insert on public.payment_submissions for insert to authenticated
  with check (app.has_permission(org_id, 'payroll:approve') or app.has_permission(org_id, 'payroll:export_aba'));
create policy payment_submissions_update on public.payment_submissions for update to authenticated
  using (app.has_permission(org_id, 'payroll:approve') or app.has_permission(org_id, 'payroll:export_aba'))
  with check (app.has_permission(org_id, 'payroll:approve') or app.has_permission(org_id, 'payroll:export_aba'));

-- STP submissions
create policy stp_submissions_org_read on public.stp_submissions for select to authenticated
  using (app.has_permission(org_id, 'payroll:view') or app.has_permission(org_id, 'payroll:report'));
create policy stp_submissions_insert on public.stp_submissions for insert to authenticated
  with check (app.has_permission(org_id, 'payroll:report') or app.has_permission(org_id, 'payroll:approve'));
create policy stp_submissions_update on public.stp_submissions for update to authenticated
  using (app.has_permission(org_id, 'payroll:report') or app.has_permission(org_id, 'payroll:approve'))
  with check (app.has_permission(org_id, 'payroll:report') or app.has_permission(org_id, 'payroll:approve'));

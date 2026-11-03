-- Align production schema with domain model used by the application.
-- Additive / idempotent where possible. Safe after 20261103000002.

-- ---------------------------------------------------------------------------
-- Timesheets: assignment linkage, source, attendance evidence, reservations
-- ---------------------------------------------------------------------------
alter table public.timesheets
  add column if not exists assignment_id text references public.shift_assignments (id) on delete set null,
  add column if not exists source text check (source is null or source in ('roster','manual','attendance')),
  add column if not exists attendance_event_ids text[] not null default '{}',
  add column if not exists unpaid_break_minutes integer,
  add column if not exists unrostered boolean not null default false,
  add column if not exists reserved_by_pay_run_id text,
  add column if not exists corrects_timesheet_id text references public.timesheets (id) on delete set null,
  add column if not exists earnings_rate text;

create index if not exists timesheets_assignment_idx
  on public.timesheets (org_id, assignment_id)
  where assignment_id is not null;

-- At most one open (non-returned, unconsumed) payable timesheet per assignment.
create unique index if not exists timesheets_one_open_per_assignment
  on public.timesheets (org_id, assignment_id)
  where assignment_id is not null
    and status <> 'returned'
    and consumed_by_pay_run_id is null
    and corrects_timesheet_id is null;

-- ---------------------------------------------------------------------------
-- Employees: explicit pay arrangement (never infer salary from missing rate)
-- ---------------------------------------------------------------------------
alter table public.employees
  add column if not exists pay_arrangement text
    check (pay_arrangement is null or pay_arrangement in ('hourly','salaried','salary_and_overtime')),
  add column if not exists salary_cents_weekly bigint,
  add column if not exists hourly_rate_cents bigint,
  add column if not exists termination_reason text;

-- ---------------------------------------------------------------------------
-- Attendance: domain assignmentId + breakPaid + recordedBy
-- ---------------------------------------------------------------------------
alter table public.attendance_events
  add column if not exists break_paid boolean,
  add column if not exists recorded_by uuid references public.profiles (id) on delete set null;

comment on column public.attendance_events.shift_assignment_id is
  'Maps to AttendanceEvent.assignmentId (and legacy shiftAssignmentId) in the application.';

-- ---------------------------------------------------------------------------
-- Offboarding cases: statuses match OffboardingCaseStatus in domain
-- ---------------------------------------------------------------------------
alter table public.offboarding_cases
  add column if not exists future_shifts_disposition text
    check (future_shifts_disposition is null or future_shifts_disposition in ('withdraw_future','keep_as_is')),
  add column if not exists access_revocation_confirmed boolean not null default false,
  add column if not exists retain_org_membership boolean not null default false,
  add column if not exists started_by uuid references public.profiles (id) on delete set null,
  add column if not exists executed_at timestamptz,
  add column if not exists executed_by uuid references public.profiles (id) on delete set null,
  add column if not exists version integer not null default 1,
  add column if not exists pending_requests_note text,
  add column if not exists outstanding_time_note text,
  add column if not exists documents_note text,
  add column if not exists final_pay_review_note text;

-- Backfill started_by from legacy created_by when present.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'offboarding_cases' and column_name = 'created_by'
  ) then
    update public.offboarding_cases
      set started_by = created_by
      where started_by is null and created_by is not null;
  end if;
end $$;

-- Replace status check to domain values. Drop old constraint if present.
do $$
begin
  alter table public.offboarding_cases drop constraint if exists offboarding_cases_status_check;
exception when undefined_object then null;
end $$;

alter table public.offboarding_cases
  drop constraint if exists offboarding_cases_status_check;

-- Normalize legacy rows before tightening the check.
update public.offboarding_cases set status = 'draft' where status = 'open';
update public.offboarding_cases set status = 'ready' where status = 'in_progress';
update public.offboarding_cases set status = 'executed' where status = 'completed';

alter table public.offboarding_cases
  alter column status set default 'draft';

alter table public.offboarding_cases
  add constraint offboarding_cases_status_check
  check (status in ('draft','ready','scheduled','executed','cancelled'));

-- checklist stored as object (domain), not array — keep jsonb unconstrained

-- ---------------------------------------------------------------------------
-- Scheduled offboarding execution outbox (durable retryable jobs)
-- ---------------------------------------------------------------------------
create table if not exists public.scheduled_workforce_jobs (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  kind text not null check (kind in ('offboarding_execute')),
  payload jsonb not null default '{}'::jsonb,
  run_after timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending','running','succeeded','failed','cancelled')),
  attempts integer not null default 0,
  last_error text,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (idempotency_key)
);
create index if not exists scheduled_workforce_jobs_due_idx
  on public.scheduled_workforce_jobs (status, run_after)
  where status = 'pending';

alter table public.scheduled_workforce_jobs enable row level security;
revoke all on public.scheduled_workforce_jobs from anon, authenticated;
grant select, insert, update on public.scheduled_workforce_jobs to authenticated;

create policy scheduled_workforce_jobs_org_read on public.scheduled_workforce_jobs
  for select to authenticated
  using (exists (
    select 1 from public.org_members m
    where m.org_id = scheduled_workforce_jobs.org_id and m.user_id = (select auth.uid())
  ));

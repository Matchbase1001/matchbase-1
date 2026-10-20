-- Employment conditions for the roster builder, timesheet correction links,
-- pay-run input fingerprints. Mirrors src/lib/domain/workforce.ts.

alter table public.employees add column if not exists conditions jsonb not null default '{}'::jsonb;
comment on column public.employees.conditions is 'Effective-dated contracted min/target/desired hours, rest rules and agreed pattern. Hard constraints are never relaxed by the roster builder.';

alter table public.timesheets add column if not exists corrects_timesheet_id text references public.timesheets(id) on delete set null;
comment on column public.timesheets.corrects_timesheet_id is 'Linked correction of an earlier (possibly payroll-consumed) entry; duplicates of consumed work are rejected without this link';

alter table public.pay_runs add column if not exists input_fingerprints jsonb not null default '{}'::jsonb;
comment on column public.pay_runs.input_fingerprints is 'Readiness fingerprints per employee at preparation; any changed rate/classification/rule/profile input invalidates approval';

alter table public.recruitment_requests add column if not exists gap_intervals jsonb not null default '[]'::jsonb;

create index if not exists shift_assignments_org_shift_status_idx on public.shift_assignments (org_id, shift_id, status);
create index if not exists timesheets_org_employee_start_idx on public.timesheets (org_id, employee_id, starts_at);
create index if not exists employees_org_status_idx on public.employees (org_id, status);

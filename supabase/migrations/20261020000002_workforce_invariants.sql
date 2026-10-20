-- Phase 1 invariants: dedicated timesheet-create permission, full gap
-- intervals on recruitment requests, timesheet reservation lifecycle
-- (reserve on draft, consume only on finalise), unrostered flag and
-- per-employee reviewed hourly rate. Mirrors src/lib/access/permissions.ts
-- and src/lib/domain/workforce.ts (parity-tested).

create or replace function app.role_permissions(r public.org_role) returns text[]
language sql immutable set search_path = '' as $$
  select case r
    when 'owner' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'scenarios:apply','marketplace:search','marketplace:invite','import:run','export:run',
      'analytics:view','team:manage','locations:assign','billing:manage','settings:manage',
      'roster:view','roster:edit','roster:publish','requests:submit','requests:approve','offers:issue','contracts:issue',
      'employees:view','onboarding:review','timesheets:create','timesheets:approve','payroll:view','payroll:manage_data','payroll:calculate','payroll:approve','payroll:export_aba','payroll:report']
    when 'admin' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'scenarios:apply','marketplace:search','marketplace:invite','import:run','export:run',
      'analytics:view','team:manage','locations:assign','settings:manage',
      'roster:view','roster:edit','roster:publish','requests:submit','requests:approve','offers:issue','contracts:issue',
      'employees:view','onboarding:review','timesheets:create','timesheets:approve','payroll:view','payroll:manage_data','payroll:calculate','payroll:approve','payroll:export_aba','payroll:report']
    when 'recruiter' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'marketplace:search','marketplace:invite','import:run','export:run','analytics:view',
      'roster:view','roster:edit','requests:submit','offers:issue','contracts:issue','employees:view','timesheets:create']
    when 'hiring_manager' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
      'interviews:manage','scenarios:run','analytics:view','roster:view','requests:submit','employees:view','timesheets:approve']
  end
$$;

alter table public.recruitment_requests add column if not exists gap_intervals jsonb not null default '[]'::jsonb;
alter table public.timesheets add column if not exists reserved_by_pay_run_id text references public.pay_runs(id) on delete set null;
alter table public.timesheets add column if not exists unrostered boolean not null default false;
alter table public.timesheets add column if not exists unpaid_break_minutes integer check (unpaid_break_minutes is null or unpaid_break_minutes between 0 and 720);
alter table public.employees add column if not exists hourly_rate_cents integer check (hourly_rate_cents is null or hourly_rate_cents >= 0);
alter table public.pay_runs add column if not exists pay_schedule_id text references public.pay_schedules(id) on delete set null;
alter table public.pay_runs drop constraint if exists pay_runs_status_check;
alter table public.pay_runs add constraint pay_runs_status_check check (status in ('draft','calculated','approved','finalised','reversed','cancelled','needs_recalculation'));

comment on column public.timesheets.reserved_by_pay_run_id is 'Draft pay-run reservation; consumption happens only on finalise, release on cancel/recalculate';
comment on column public.recruitment_requests.gap_intervals is 'All uncovered intervals captured at request creation (not only the first segment)';

-- Align attendance_corrections with domain AttendanceCorrection, confirm
-- pay_runs.status includes needs_recalculation, and add shift demand/assignment
-- self-read RLS so employees (not org_members) can SELECT their own roster rows.

-- ---------------------------------------------------------------------------
-- attendance_corrections → domain column names
-- ---------------------------------------------------------------------------
alter table public.attendance_corrections
  add column if not exists related_event_ids text[] not null default '{}',
  add column if not exists related_timesheet_id text references public.timesheets (id) on delete set null,
  add column if not exists requested_by uuid references public.profiles (id) on delete set null,
  add column if not exists reviewed_by uuid references public.profiles (id) on delete set null,
  add column if not exists review_reason text;

-- Backfill from legacy column names when present.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_corrections' and column_name = 'target_event_id'
  ) then
    update public.attendance_corrections
      set related_event_ids = array[target_event_id]
      where target_event_id is not null
        and cardinality(related_event_ids) = 0;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_corrections' and column_name = 'timesheet_id'
  ) then
    update public.attendance_corrections
      set related_timesheet_id = timesheet_id
      where related_timesheet_id is null and timesheet_id is not null;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_corrections' and column_name = 'actor_user_id'
  ) then
    update public.attendance_corrections
      set requested_by = actor_user_id
      where requested_by is null and actor_user_id is not null;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_corrections' and column_name = 'reviewer_user_id'
  ) then
    update public.attendance_corrections
      set reviewed_by = reviewer_user_id
      where reviewed_by is null and reviewer_user_id is not null;
  end if;
end $$;

alter table public.attendance_corrections
  drop column if exists target_event_id,
  drop column if exists timesheet_id,
  drop column if exists actor_user_id,
  drop column if exists reviewer_user_id;

comment on column public.attendance_corrections.related_event_ids is
  'Maps to AttendanceCorrection.relatedEventIds — original punch evidence stays immutable.';
comment on column public.attendance_corrections.related_timesheet_id is
  'Maps to AttendanceCorrection.relatedTimesheetId (source sheet and/or approved correction sheet).';
comment on column public.attendance_corrections.requested_by is
  'Maps to AttendanceCorrection.requestedBy.';
comment on column public.attendance_corrections.reviewed_by is
  'Maps to AttendanceCorrection.reviewedBy.';
comment on column public.attendance_corrections.review_reason is
  'Maps to AttendanceCorrection.reviewReason.';

-- Managers with timesheets:approve may request on behalf of an employee.
drop policy if exists attendance_corrections_insert on public.attendance_corrections;
create policy attendance_corrections_insert on public.attendance_corrections for insert to authenticated
  with check (
    app.has_permission(org_id, 'timesheets:create')
    or app.has_permission(org_id, 'timesheets:approve')
    or exists (select 1 from public.employees e where e.id = employee_id and e.user_id = (select auth.uid()) and e.org_id = org_id)
  );

-- ---------------------------------------------------------------------------
-- pay_runs.status: needs_recalculation (idempotent re-assert)
-- Already added in 20261020000002; re-apply so fresh environments stay aligned.
-- ---------------------------------------------------------------------------
alter table public.pay_runs drop constraint if exists pay_runs_status_check;
alter table public.pay_runs
  add constraint pay_runs_status_check
  check (status in ('draft','calculated','approved','finalised','reversed','cancelled','needs_recalculation'));

-- ---------------------------------------------------------------------------
-- Shift self-read: employees who are not org_members can still see their roster
-- ---------------------------------------------------------------------------
drop policy if exists shift_assignments_self_read on public.shift_assignments;
create policy shift_assignments_self_read on public.shift_assignments for select to authenticated
  using (exists (
    select 1 from public.employees e
    where e.id = shift_assignments.employee_id
      and e.user_id = (select auth.uid())
  ));

drop policy if exists shift_demands_self_read on public.shift_demands;
create policy shift_demands_self_read on public.shift_demands for select to authenticated
  using (exists (
    select 1
    from public.shift_assignments a
    join public.employees e on e.id = a.employee_id
    where a.shift_id = shift_demands.id
      and e.user_id = (select auth.uid())
  ));

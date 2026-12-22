-- Live payroll cutover: extra domain fields, synthetic rule pack, and org-member writes.
-- Pay figures stay synthetic. This does not enable live ATO, bank, or super lodgement.

alter table public.pay_schedules add column if not exists extras jsonb not null default '{}'::jsonb;
alter table public.pay_runs add column if not exists extras jsonb not null default '{}'::jsonb;
alter table public.payroll_profiles add column if not exists extras jsonb not null default '{}'::jsonb;
alter table public.employees add column if not exists extras jsonb not null default '{}'::jsonb;
alter table public.payslips add column if not exists extras jsonb not null default '{}'::jsonb;
alter table public.aba_exports add column if not exists extras jsonb not null default '{}'::jsonb;

insert into public.rule_packs (
  id, label, status, effective_from, currency, base_hourly_cents, penalty_bps_by_weekday,
  weekly_ordinary_minutes, overtime_multiplier_bps, withholding_bps, super_bps, provenance
) values (
  'synthetic_au_demo_v1',
  'Synthetic demo rule pack v1 (not an award, not reviewed for live use)',
  'synthetic',
  '2026-01-01',
  'AUD',
  3200,
  array[10000, 10000, 10000, 10000, 10000, 12500, 15000],
  2280,
  15000,
  1500,
  1200,
  'Invented for product demonstration. No Fair Work/ATO source.'
) on conflict (id) do nothing;

grant select on public.rule_packs to authenticated;
alter table public.rule_packs enable row level security;
drop policy if exists rule_packs_read on public.rule_packs;
create policy rule_packs_read on public.rule_packs for select to authenticated using (true);

do $$
declare
  t text;
begin
  foreach t in array array[
    'employees',
    'timesheets',
    'payroll_profiles',
    'pay_schedules',
    'pay_runs',
    'payslips',
    'aba_exports',
    'onboarding_tasks',
    'offers',
    'contracts'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_org_write', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (exists (select 1 from public.org_members m where m.org_id = %I.org_id and m.user_id = (select auth.uid()))) with check (exists (select 1 from public.org_members m where m.org_id = %I.org_id and m.user_id = (select auth.uid())))',
      t || '_org_write', t, t, t
    );
  end loop;
end $$;

drop policy if exists timesheets_self_write on public.timesheets;
create policy timesheets_self_write on public.timesheets for all to authenticated
  using (exists (select 1 from public.employees e where e.id = timesheets.employee_id and e.user_id = (select auth.uid())))
  with check (exists (select 1 from public.employees e where e.id = timesheets.employee_id and e.user_id = (select auth.uid())));

drop policy if exists employment_invitations_org_write on public.employment_invitations;
create policy employment_invitations_org_write on public.employment_invitations for all to authenticated
  using (exists (select 1 from public.org_members m where m.org_id = employment_invitations.org_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.org_members m where m.org_id = employment_invitations.org_id and m.user_id = (select auth.uid())));

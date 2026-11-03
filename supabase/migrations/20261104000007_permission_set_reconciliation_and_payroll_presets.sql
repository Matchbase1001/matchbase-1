-- Built-in permission-set reconciliation (catalog v3) + payroll presets.
-- Does NOT claim migration complete solely via role_permissions() — saved
-- permission_sets.permissions take precedence and must be reconciled.

-- Expand built_in allowlist for workplace_manager + payroll presets.
alter table public.permission_sets drop constraint if exists permission_sets_built_in_check;
alter table public.permission_sets
  add constraint permission_sets_built_in_check
  check (built_in is null or built_in in (
    'full_access', 'recruiter', 'hiring_manager', 'workplace_manager',
    'payroll_operator', 'payroll_approver', 'payroll_desk'
  ));

alter table public.permission_sets
  add column if not exists defaults_version integer;

-- Owner review queue for ambiguous customisations (never auto-applied).
create table if not exists public.access_review_items (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  set_id text not null references public.permission_sets (id) on delete cascade,
  set_name text not null,
  built_in text not null,
  status text not null default 'pending_owner_review'
    check (status in ('pending_owner_review', 'accepted_proposed', 'kept_custom')),
  current_permissions text[] not null default '{}',
  proposed_permissions text[] not null default '{}',
  current_assigned_jobs_only boolean not null default false,
  proposed_assigned_jobs_only boolean not null default false,
  reason text not null default '',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists access_review_items_pending_set_uidx
  on public.access_review_items (org_id, set_id)
  where status = 'pending_owner_review';
create index if not exists access_review_items_org_status_idx
  on public.access_review_items (org_id, status);

alter table public.access_review_items enable row level security;
revoke all on public.access_review_items from anon, authenticated;
grant select, insert, update on public.access_review_items to authenticated;

create policy access_review_items_org_read on public.access_review_items for select to authenticated
  using (exists (select 1 from public.org_members m where m.org_id = access_review_items.org_id and m.user_id = (select auth.uid())));
create policy access_review_items_manage on public.access_review_items for all to authenticated
  using (app.has_permission(org_id, 'team:manage'))
  with check (app.has_permission(org_id, 'team:manage'));

-- Idempotent: update untouched historical recruiter defaults → catalog allowlist.
update public.permission_sets ps
set
  permissions = array[
    'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
    'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
    'marketplace:search','marketplace:invite','import:run','export:run','analytics:view',
    'requests:submit','offers:issue','contracts:issue','employees:view'
  ]::text[],
  description = 'Runs hiring across all jobs: candidates, clarifications, interviews and the talent pool. No roster ops, timesheets or payroll.',
  defaults_version = 3,
  assigned_jobs_only = false
where ps.built_in = 'recruiter'
  and coalesce(ps.defaults_version, 0) < 3
  and ps.permissions @> array[
    'roster:edit','timesheets:create'
  ]::text[]
  and ps.permissions <@ array[
    'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
    'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
    'marketplace:search','marketplace:invite','import:run','export:run','analytics:view',
    'roster:view','roster:edit','requests:submit','offers:issue','contracts:issue','employees:view','timesheets:create'
  ]::text[];

-- Untouched hiring_manager historical defaults.
update public.permission_sets ps
set
  permissions = array[
    'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
    'interviews:manage','scenarios:run','analytics:view','requests:submit','employees:view'
  ]::text[],
  description = 'Only the jobs they''re assigned to or create. Can publish jobs, review applicants and give feedback.',
  defaults_version = 3,
  assigned_jobs_only = true
where ps.built_in = 'hiring_manager'
  and coalesce(ps.defaults_version, 0) < 3
  and ps.permissions @> array['timesheets:approve']::text[]
  and ps.permissions <@ array[
    'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
    'interviews:manage','scenarios:run','analytics:view','roster:view','requests:submit','employees:view','timesheets:approve'
  ]::text[];

-- Untouched workplace_manager historical defaults (with or without requests:*).
update public.permission_sets ps
set
  permissions = array[
    'roster:view','roster:edit','requests:submit','requests:approve','employees:view','employees:edit',
    'timesheets:approve','timesheets:create','onboarding:review','analytics:view'
  ]::text[],
  description = 'Draft schedule, My Team directory, leave and timesheet oversight. Does not publish roster by default, end employment, approve pay runs, or manage billing.',
  defaults_version = 3,
  assigned_jobs_only = false
where ps.built_in = 'workplace_manager'
  and coalesce(ps.defaults_version, 0) < 3
  and ps.permissions @> array['employees:offboard']::text[];

-- Queue ambiguous recruiter/HM/WM sets (built_in set, not matching historical or current) for owner review.
insert into public.access_review_items (
  org_id, set_id, set_name, built_in, status,
  current_permissions, proposed_permissions,
  current_assigned_jobs_only, proposed_assigned_jobs_only, reason
)
select
  ps.org_id,
  ps.id,
  ps.name,
  ps.built_in,
  'pending_owner_review',
  ps.permissions,
  case ps.built_in
    when 'recruiter' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'marketplace:search','marketplace:invite','import:run','export:run','analytics:view',
      'requests:submit','offers:issue','contracts:issue','employees:view'
    ]::text[]
    when 'hiring_manager' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
      'interviews:manage','scenarios:run','analytics:view','requests:submit','employees:view'
    ]::text[]
    when 'workplace_manager' then array[
      'roster:view','roster:edit','requests:submit','requests:approve','employees:view','employees:edit',
      'timesheets:approve','timesheets:create','onboarding:review','analytics:view'
    ]::text[]
    else ps.permissions
  end,
  ps.assigned_jobs_only,
  case when ps.built_in = 'hiring_manager' then true else false end,
  'Built-in set does not match known historical or current defaults. Not auto-migrated — owner must review.'
from public.permission_sets ps
where ps.built_in in ('recruiter', 'hiring_manager', 'workplace_manager')
  and coalesce(ps.defaults_version, 0) < 3
  and not exists (
    select 1 from public.access_review_items r
    where r.set_id = ps.id and r.status = 'pending_owner_review'
  )
  -- Exclude rows already updated above (defaults_version stamped) and exact current fingerprints.
  and not (
    ps.built_in = 'recruiter' and ps.permissions <@ array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'marketplace:search','marketplace:invite','import:run','export:run','analytics:view',
      'requests:submit','offers:issue','contracts:issue','employees:view'
    ]::text[]
    and array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'marketplace:search','marketplace:invite','import:run','export:run','analytics:view',
      'requests:submit','offers:issue','contracts:issue','employees:view'
    ]::text[] <@ ps.permissions
  )
  and not (
    ps.built_in = 'hiring_manager' and ps.permissions <@ array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
      'interviews:manage','scenarios:run','analytics:view','requests:submit','employees:view'
    ]::text[]
    and array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
      'interviews:manage','scenarios:run','analytics:view','requests:submit','employees:view'
    ]::text[] <@ ps.permissions
  );

-- Stamp already-current sets.
update public.permission_sets ps
set defaults_version = 3
where ps.built_in in ('recruiter', 'hiring_manager', 'workplace_manager', 'full_access')
  and coalesce(ps.defaults_version, 0) < 3
  and (
    (ps.built_in = 'recruiter' and ps.permissions @> array['offers:issue']::text[] and not (ps.permissions @> array['roster:edit']::text[]))
    or (ps.built_in = 'hiring_manager' and not (ps.permissions @> array['timesheets:approve']::text[]))
    or (ps.built_in = 'workplace_manager' and not (ps.permissions @> array['employees:offboard']::text[]) and ps.permissions @> array['roster:edit']::text[])
    or ps.built_in = 'full_access'
  );

-- Create missing payroll built-in sets per organisation (idempotent on id pattern).
insert into public.permission_sets (id, org_id, name, description, level, permissions, assigned_jobs_only, built_in, defaults_version, created_at)
select
  'pset_' || o.id || '_payroll_operator',
  o.id,
  'Payroll operator',
  'Payroll setup, timesheet review and pay-run calculation. Cannot finalise payroll, export ABA, manage billing or access.',
  'standard',
  array['employees:view','timesheets:create','timesheets:approve','payroll:view','payroll:manage_data','payroll:calculate','analytics:view']::text[],
  false,
  'payroll_operator',
  3,
  now()
from public.organisations o
where not exists (
  select 1 from public.permission_sets ps where ps.org_id = o.id and ps.built_in = 'payroll_operator'
);

insert into public.permission_sets (id, org_id, name, description, level, permissions, assigned_jobs_only, built_in, defaults_version, created_at)
select
  'pset_' || o.id || '_payroll_approver',
  o.id,
  'Payroll approver',
  'Review and finalise pay runs, plus payment export/reporting. Cannot change payroll setup data or manage hiring/billing/access.',
  'standard',
  array['employees:view','payroll:view','payroll:approve','payroll:export_aba','payroll:report']::text[],
  false,
  'payroll_approver',
  3,
  now()
from public.organisations o
where not exists (
  select 1 from public.permission_sets ps where ps.org_id = o.id and ps.built_in = 'payroll_approver'
);

insert into public.permission_sets (id, org_id, name, description, level, permissions, assigned_jobs_only, built_in, defaults_version, created_at)
select
  'pset_' || o.id || '_payroll_desk',
  o.id,
  'Payroll desk',
  'Prepare and approve payroll in one set for small teams. Cannot manage billing or team access. Prefer separate operator/approver where duties must be split.',
  'enhanced',
  array['employees:view','timesheets:create','timesheets:approve','payroll:view','payroll:manage_data','payroll:calculate','payroll:approve','payroll:export_aba','payroll:report','analytics:view']::text[],
  false,
  'payroll_desk',
  3,
  now()
from public.organisations o
where not exists (
  select 1 from public.permission_sets ps where ps.org_id = o.id and ps.built_in = 'payroll_desk'
);

-- Keep app.role_permissions in sync with TypeScript allowlists (same as 0006).
create or replace function app.role_permissions(r public.org_role) returns text[]
language sql immutable set search_path = '' as $$
  select case r
    when 'owner' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'scenarios:apply','marketplace:search','marketplace:invite','import:run','export:run',
      'analytics:view','team:manage','locations:assign','billing:manage','settings:manage',
      'roster:view','roster:edit','roster:publish','requests:submit','requests:approve','offers:issue','contracts:issue',
      'employees:view','employees:edit','employees:offboard','employees:manage_access','onboarding:review',
      'timesheets:create','timesheets:approve','payroll:view','payroll:manage_data','payroll:calculate','payroll:approve','payroll:export_aba','payroll:report']
    when 'admin' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'scenarios:apply','marketplace:search','marketplace:invite','import:run','export:run',
      'analytics:view','team:manage','locations:assign','settings:manage',
      'roster:view','roster:edit','roster:publish','requests:submit','requests:approve','offers:issue','contracts:issue',
      'employees:view','employees:edit','employees:offboard','employees:manage_access','onboarding:review',
      'timesheets:create','timesheets:approve','payroll:view','payroll:manage_data','payroll:calculate','payroll:approve','payroll:export_aba','payroll:report']
    when 'recruiter' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'marketplace:search','marketplace:invite','import:run','export:run','analytics:view',
      'requests:submit','offers:issue','contracts:issue','employees:view']
    when 'hiring_manager' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
      'interviews:manage','scenarios:run','analytics:view','requests:submit','employees:view']
  end
$$;

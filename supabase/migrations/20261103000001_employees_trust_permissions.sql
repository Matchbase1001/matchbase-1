-- Phase 1 trust foundations: employee edit / offboard / manage_access
-- permissions. Mirrors src/lib/access/permissions.ts ROLE_PERMISSIONS
-- (parity-tested via planning-privacy-billing).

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
      'roster:view','roster:edit','requests:submit','offers:issue','contracts:issue','employees:view','timesheets:create']
    when 'hiring_manager' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
      'interviews:manage','scenarios:run','analytics:view','roster:view','requests:submit','employees:view','timesheets:approve']
  end
$$;

-- Every employer role can create, edit and publish jobs.
-- Hiring managers stay limited to assigned jobs, so a job they create is
-- assigned to them automatically.

create or replace function app.role_permissions(r public.org_role) returns text[]
language sql immutable set search_path = '' as $$
  select case r
    when 'owner' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'scenarios:apply','marketplace:search','marketplace:invite','import:run','export:run',
      'analytics:view','team:manage','billing:manage','settings:manage']
    when 'admin' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'scenarios:apply','marketplace:search','marketplace:invite','import:run','export:run',
      'analytics:view','team:manage','settings:manage']
    when 'recruiter' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'marketplace:search','marketplace:invite','import:run','export:run','analytics:view']
    when 'hiring_manager' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
      'interviews:manage','scenarios:run','analytics:view']
  end
$$;

create function app.assign_job_to_creating_hiring_manager() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and app.member_role(new.org_id) = 'hiring_manager' then
    update public.org_members m
      set assigned_job_ids = array_append(m.assigned_job_ids, new.id)
      where m.org_id = new.org_id and m.user_id = (select auth.uid()) and not (new.id = any (m.assigned_job_ids));
  end if;
  return null;
end;
$$;
create trigger jobs_assign_creating_hiring_manager after insert on public.jobs
  for each row execute function app.assign_job_to_creating_hiring_manager();

-- Employer job writes from the app (signed-in user, row level security on).
--
-- The original grants let employers insert jobs but only update a fixed column
-- list, and never delete. The app also keeps the public slug in step with a
-- draft's title and stores several employment types plus linked workplaces, so
-- saving a draft or an edited job failed with "permission denied".
--
-- org_id, id, created_at and requirements_version stay off the update list:
-- a job can never be moved to another organisation, and the version is bumped
-- by the existing trigger when requirements change.

grant update (slug, employment_types, workplace_ids, updated_at) on public.jobs to authenticated;
grant delete on public.jobs to authenticated;

drop policy if exists jobs_delete on public.jobs;
create policy jobs_delete on public.jobs for delete to authenticated
  using (app.can_access_org_job(org_id, id, location) and app.has_permission(org_id, 'jobs:edit'));

-- Public adverts: add the columns the apply page and job search need. New
-- columns go at the end so existing readers of the view keep working.
create or replace view public.public_job_postings with (security_barrier = true) as
  select j.id, j.slug, j.org_id, o.name as org_name, j.title, j.department, j.industry, j.employment_type, j.positions,
         j.description, j.responsibilities, j.location, j.arrangement, j.salary, j.weekly_hours, j.contract_duration,
         j.start_date, j.deadline, j.requirements, j.questions, j.published_at,
         j.employment_types, j.marketplace_visible, j.status, j.requirements_version, j.created_at, j.updated_at
  from public.jobs j
  join public.organisations o on o.id = j.org_id
  where j.status = 'open' and o.suspended_at is null;
grant select on public.public_job_postings to anon, authenticated;

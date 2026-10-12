-- Row-level security, privileges and integrity triggers.
--
-- Model:
-- * The browser only ever holds the anon key + the user's JWT.
-- * Server code uses the user-scoped client for employer/candidate actions so
--   RLS applies as a second line of defence behind server-side checks.
-- * The service-role client is reserved for: the public application endpoint,
--   Autopilot/matching jobs, candidate answers that rewrite application facts,
--   the Stripe webhook and invitation acceptance. It never reaches the browser.
-- * Platform administrators get aggregate functions only — no policy grants
--   them candidate rows.

grant usage on schema app to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Permission helpers (mirror src/server/auth/permissions.ts)
-- ---------------------------------------------------------------------------

create function app.role_permissions(r public.org_role) returns text[]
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
      'applications:view','applications:move','notes:write','feedback:write','interviews:manage','scenarios:run',
      'analytics:view']
  end
$$;

create function app.member_role(p_org text) returns public.org_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.org_members m where m.org_id = p_org and m.user_id = (select auth.uid())
$$;

create function app.has_permission(p_org text, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_perm = any (app.role_permissions(app.member_role(p_org))), false)
$$;

-- Tenant isolation plus hiring-manager job assignment.
create function app.can_access_job(p_job text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.jobs j
    join public.org_members m on m.org_id = j.org_id and m.user_id = (select auth.uid())
    where j.id = p_job and (m.role <> 'hiring_manager' or j.id = any (m.assigned_job_ids))
  )
$$;

-- Row-local variant for policies on jobs itself (works for rows being inserted).
create function app.can_access_org_job(p_org text, p_job text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org and m.user_id = (select auth.uid())
      and (m.role <> 'hiring_manager' or p_job = any (m.assigned_job_ids))
  )
$$;

create function app.can_job_permission(p_job text, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.jobs j
    join public.org_members m on m.org_id = j.org_id and m.user_id = (select auth.uid())
    where j.id = p_job
      and (m.role <> 'hiring_manager' or j.id = any (m.assigned_job_ids))
      and p_perm = any (app.role_permissions(m.role))
  )
$$;

create function app.current_candidate_id() returns text
language sql stable security definer set search_path = '' as $$
  select c.id from public.candidates c where c.user_id = (select auth.uid())
$$;

create function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.platform_role = 'platform_admin')
$$;

create function app.shares_org_with(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.org_members a join public.org_members b on a.org_id = b.org_id
    where a.user_id = (select auth.uid()) and b.user_id = p_user
  )
$$;

-- Entitlements come from the server-side subscription record only.
create function app.effective_plan(p_org text) returns public.subscription_plans
language sql stable security definer set search_path = '' as $$
  select p.*
  from public.subscription_plans p
  where p.id = coalesce(
    (select s.plan_id from public.subscriptions s
      where s.org_id = p_org and s.status in ('trialing', 'active', 'past_due')),
    'free'::public.plan_id)
$$;

create function app.org_has_feature(p_org text, p_feature text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_feature = any ((app.effective_plan(p_org)).features)
$$;

-- ---------------------------------------------------------------------------
-- Integrity triggers (apply to every client, including direct API calls)
-- ---------------------------------------------------------------------------

-- Plan limit on open jobs.
create function app.enforce_open_job_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  max_open integer;
  open_count integer;
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open') then
    max_open := ((app.effective_plan(new.org_id)).limits ->> 'activeJobs')::integer;
    if max_open is not null then
      select count(*) into open_count from public.jobs where org_id = new.org_id and status = 'open' and id <> new.id;
      if open_count + 1 > max_open then
        raise exception 'Plan limit reached: % open jobs allowed', max_open using errcode = 'P0001';
      end if;
    end if;
  end if;
  return new;
end;
$$;
create trigger jobs_open_limit before insert or update of status on public.jobs
  for each row execute function app.enforce_open_job_limit();

-- Moving into a protected stage needs applications:move_sensitive.
-- System updates (no JWT, e.g. service role) are not restricted here; they're checked in server code.
create function app.enforce_sensitive_stage() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  is_sensitive boolean;
begin
  if (select auth.uid()) is null or new.stage = old.stage then
    return new;
  end if;
  select coalesce(bool_or((s ->> 'id') = new.stage::text and (s ->> 'sensitive')::boolean), false)
    into is_sensitive
    from public.organisations o, jsonb_array_elements(o.settings -> 'pipelineStages') s
    where o.id = new.org_id;
  is_sensitive := is_sensitive or new.stage in ('offer', 'hired');
  if is_sensitive and not app.has_permission(new.org_id, 'applications:move_sensitive') then
    raise exception 'Your role cannot move applications to %', new.stage using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger applications_sensitive_stage before update of stage on public.applications
  for each row execute function app.enforce_sensitive_stage();

-- Every organisation keeps at least one owner.
create function app.ensure_owner_remains() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.organisations o where o.id = old.org_id)
     and not exists (select 1 from public.org_members m where m.org_id = old.org_id and m.role = 'owner') then
    raise exception 'An organisation must keep at least one owner';
  end if;
  return null;
end;
$$;
create trigger org_members_owner_guard after update of role or delete on public.org_members
  for each row execute function app.ensure_owner_remains();

-- Applications, matches and interviews must belong to the same organisation as their job.
create function app.ensure_same_org_as_job() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.jobs j where j.id = new.job_id and j.org_id = new.org_id) then
    raise exception 'Organisation mismatch for job %', new.job_id;
  end if;
  return new;
end;
$$;
create trigger applications_same_org before insert or update of org_id, job_id on public.applications for each row execute function app.ensure_same_org_as_job();
create trigger match_results_same_org before insert or update of org_id, job_id on public.match_results for each row execute function app.ensure_same_org_as_job();
create trigger interviews_same_org before insert or update of org_id, job_id on public.interviews for each row execute function app.ensure_same_org_as_job();
create trigger clarifications_same_org before insert or update of org_id, job_id on public.clarification_requests for each row execute function app.ensure_same_org_as_job();

-- ---------------------------------------------------------------------------
-- Privileges: start from nothing, grant what policies allow.
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

grant select on public.subscription_plans to anon, authenticated;

grant select on
  public.profiles, public.organisations, public.org_members, public.org_invitations, public.jobs, public.candidates,
  public.candidate_resumes, public.candidate_photos, public.conversations, public.conversation_messages, public.consent_events, public.import_jobs, public.applications, public.application_stage_changes,
  public.application_notes, public.application_documents, public.match_results, public.matching_runs,
  public.clarification_requests, public.shortlists, public.saved_filters, public.interviews, public.interview_feedback,
  public.talent_pools, public.talent_pool_members, public.candidate_invitations,
  public.hiring_scenarios, public.subscriptions, public.invoices, public.usage_events,
  public.notifications, public.audit_logs, public.data_access_logs, public.deletion_requests
to authenticated;

grant update (name) on public.profiles to authenticated;
grant update (name, settings) on public.organisations to authenticated;
grant update (role, title, assigned_job_ids), delete on public.org_members to authenticated;
grant insert (org_id, email, role, title, assigned_job_ids, invited_by), update (status) on public.org_invitations to authenticated;
grant insert, update (title, department, industry, employment_type, positions, description, responsibilities, location, arrangement, salary, weekly_hours, contract_duration, start_date, deadline, hiring_manager_id, reference, status, requirements, questions, marketplace_visible, published_at) on public.jobs to authenticated;
grant update (full_name, preferred_name, phone, location, headline, summary, search_status, experience, skills, education, interests, qualifications, years_experience, availability, preferences, work_rights, work_rights_text, marketplace_discoverable, marketplace_paused, hidden_org_ids, notification_prefs, profile_updated_at, availability_updated_at, salary_updated_at) on public.candidates to authenticated;
grant insert, update, delete on public.candidate_resumes to authenticated;
grant insert, update, delete on public.candidate_photos to authenticated;
grant insert, update (updated_at) on public.conversations to authenticated;
grant insert on public.conversation_messages to authenticated;
grant insert (candidate_id, type, granted, context) on public.consent_events to authenticated;
grant update (stage, assigned_recruiter_id, override, marked_for_review, first_reviewed_at) on public.applications to authenticated;
grant insert (application_id, from_stage, to_stage, by, note) on public.application_stage_changes to authenticated;
grant insert (application_id, author_id, body) on public.application_notes to authenticated;
grant insert, update (status) on public.clarification_requests to authenticated;
grant insert, update, delete on public.shortlists, public.saved_filters, public.talent_pools, public.hiring_scenarios to authenticated;
grant insert, delete on public.talent_pool_members to authenticated;
grant insert, update (scheduled_at, duration_minutes, timezone, format, location_or_link, interviewer_ids, status) on public.interviews to authenticated;
grant insert (interview_id, author_id, recommendation, notes) on public.interview_feedback to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant insert (user_id, candidate_id) on public.deletion_requests to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','organisations','org_members','org_invitations','jobs','candidates','candidate_resumes','candidate_photos','conversations','conversation_messages','consent_events','import_jobs',
    'applications','application_stage_changes','application_notes','application_documents','match_results',
    'matching_runs','clarification_requests','shortlists','saved_filters','interviews','interview_feedback',
    'talent_pools','talent_pool_members','candidate_invitations',
    'hiring_scenarios','subscription_plans','subscriptions','invoices','usage_events','stripe_events',
    'notifications','audit_logs','data_access_logs','support_issues','deletion_requests']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Profiles
create policy profiles_self on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_colleagues on public.profiles for select to authenticated using (app.shares_org_with(id));
create policy profiles_update_self on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Organisations & team
create policy organisations_member on public.organisations for select to authenticated using (app.member_role(id) is not null);
create policy organisations_settings on public.organisations for update to authenticated
  using (app.has_permission(id, 'settings:manage')) with check (app.has_permission(id, 'settings:manage'));

create policy org_members_member on public.org_members for select to authenticated using (app.member_role(org_id) is not null);
create policy org_members_manage on public.org_members for update to authenticated
  using (app.has_permission(org_id, 'team:manage') and (role <> 'owner' or app.member_role(org_id) = 'owner'))
  with check (app.has_permission(org_id, 'team:manage') and (role <> 'owner' or app.member_role(org_id) = 'owner'));
create policy org_members_remove on public.org_members for delete to authenticated
  using (app.has_permission(org_id, 'team:manage') and user_id <> (select auth.uid()) and (role <> 'owner' or app.member_role(org_id) = 'owner'));

create policy org_invitations_manage_select on public.org_invitations for select to authenticated using (app.has_permission(org_id, 'team:manage'));
create policy org_invitations_manage_insert on public.org_invitations for insert to authenticated
  with check (app.has_permission(org_id, 'team:manage') and invited_by = (select auth.uid()) and (role <> 'owner' or app.member_role(org_id) = 'owner'));
create policy org_invitations_manage_update on public.org_invitations for update to authenticated
  using (app.has_permission(org_id, 'team:manage')) with check (app.has_permission(org_id, 'team:manage'));

-- Jobs
create policy jobs_select on public.jobs for select to authenticated using (app.can_access_org_job(org_id, id));
create policy jobs_insert on public.jobs for insert to authenticated with check (app.has_permission(org_id, 'jobs:create'));
create policy jobs_update on public.jobs for update to authenticated
  using (app.can_access_org_job(org_id, id) and app.has_permission(org_id, 'jobs:edit')) with check (app.has_permission(org_id, 'jobs:edit'));

-- Candidates: own profile; employers only see people who applied to a job they can access.
create policy candidates_self on public.candidates for select to authenticated using (user_id = (select auth.uid()));
create policy candidates_applicants on public.candidates for select to authenticated using (
  exists (select 1 from public.applications a where a.candidate_id = candidates.id and app.can_job_permission(a.job_id, 'applications:view'))
);
create policy candidates_update_self on public.candidates for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy candidate_resumes_self on public.candidate_resumes for all to authenticated
  using (candidate_id = app.current_candidate_id()) with check (candidate_id = app.current_candidate_id());

create policy candidate_photos_self on public.candidate_photos for all to authenticated
  using (candidate_id = app.current_candidate_id()) with check (candidate_id = app.current_candidate_id());
create policy candidate_photos_employer on public.candidate_photos for select to authenticated
  using (
    exists (
      select 1 from public.applications a
      where a.candidate_id = candidate_photos.candidate_id
        and app.can_job_permission(a.job_id, 'applications:view')
    )
  );

create policy conversations_candidate on public.conversations for select to authenticated
  using (candidate_id = app.current_candidate_id());
create policy conversations_employer on public.conversations for select to authenticated
  using (
    exists (
      select 1 from public.applications a
      where a.org_id = conversations.org_id
        and a.candidate_id = conversations.candidate_id
        and app.can_job_permission(a.job_id, 'applications:view')
    )
  );
create policy conversations_employer_insert on public.conversations for insert to authenticated
  with check (
    exists (
      select 1 from public.applications a
      where a.org_id = conversations.org_id
        and a.candidate_id = conversations.candidate_id
        and app.can_job_permission(a.job_id, 'applications:view')
    )
  );
create policy conversations_touch on public.conversations for update to authenticated
  using (
    candidate_id = app.current_candidate_id()
    or exists (
      select 1 from public.applications a
      where a.org_id = conversations.org_id
        and a.candidate_id = conversations.candidate_id
        and app.can_job_permission(a.job_id, 'applications:view')
    )
  )
  with check (
    candidate_id = app.current_candidate_id()
    or exists (
      select 1 from public.applications a
      where a.org_id = conversations.org_id
        and a.candidate_id = conversations.candidate_id
        and app.can_job_permission(a.job_id, 'applications:view')
    )
  );

create policy conversation_messages_read on public.conversation_messages for select to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (
          c.candidate_id = app.current_candidate_id()
          or exists (
            select 1 from public.applications a
            where a.org_id = c.org_id
              and a.candidate_id = c.candidate_id
              and app.can_job_permission(a.job_id, 'applications:view')
          )
        )
    )
  );
create policy conversation_messages_insert on public.conversation_messages for insert to authenticated
  with check (
    sender_user_id = (select auth.uid())
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (
          c.candidate_id = app.current_candidate_id()
          or exists (
            select 1 from public.applications a
            where a.org_id = c.org_id
              and a.candidate_id = c.candidate_id
              and app.can_job_permission(a.job_id, 'applications:view')
          )
        )
    )
  );

create policy consent_events_self on public.consent_events for select to authenticated using (candidate_id = app.current_candidate_id());
create policy consent_events_insert_self on public.consent_events for insert to authenticated with check (candidate_id = app.current_candidate_id());

-- Applications & related
create policy applications_employer on public.applications for select to authenticated using (app.can_job_permission(job_id, 'applications:view'));
create policy applications_candidate on public.applications for select to authenticated using (candidate_id = app.current_candidate_id());
create policy applications_move on public.applications for update to authenticated
  using (app.can_job_permission(job_id, 'applications:move')) with check (app.can_job_permission(job_id, 'applications:move'));

create policy stage_changes_employer on public.application_stage_changes for select to authenticated using (
  exists (select 1 from public.applications a where a.id = application_id and app.can_job_permission(a.job_id, 'applications:view')));
create policy stage_changes_candidate on public.application_stage_changes for select to authenticated using (
  exists (select 1 from public.applications a where a.id = application_id and a.candidate_id = app.current_candidate_id()));
create policy stage_changes_insert on public.application_stage_changes for insert to authenticated with check (
  by = (select auth.uid()) and exists (select 1 from public.applications a where a.id = application_id and app.can_job_permission(a.job_id, 'applications:move')));

-- Recruiter notes are internal: never visible to candidates.
create policy notes_employer on public.application_notes for select to authenticated using (
  exists (select 1 from public.applications a where a.id = application_id and app.can_job_permission(a.job_id, 'applications:view')));
create policy notes_insert on public.application_notes for insert to authenticated with check (
  author_id = (select auth.uid()) and exists (select 1 from public.applications a where a.id = application_id and app.can_job_permission(a.job_id, 'notes:write')));

create policy documents_employer on public.application_documents for select to authenticated using (
  exists (select 1 from public.applications a where a.id = application_id and app.can_job_permission(a.job_id, 'applications:view')));
create policy documents_candidate on public.application_documents for select to authenticated using (
  exists (select 1 from public.applications a where a.id = application_id and a.candidate_id = app.current_candidate_id()));

-- Employer-side match results (candidates see their own job-fit view computed separately).
create policy match_results_employer on public.match_results for select to authenticated using (app.can_job_permission(job_id, 'applications:view'));
create policy matching_runs_member on public.matching_runs for select to authenticated using (app.can_access_job(job_id));

create policy clarifications_employer on public.clarification_requests for select to authenticated using (app.can_job_permission(job_id, 'applications:view'));
create policy clarifications_candidate on public.clarification_requests for select to authenticated using (candidate_id = app.current_candidate_id());
create policy clarifications_send on public.clarification_requests for insert to authenticated with check (
  app.can_job_permission(job_id, 'clarifications:send') and created_by = (select auth.uid()) and status = 'pending');
create policy clarifications_cancel on public.clarification_requests for update to authenticated
  using (app.can_job_permission(job_id, 'clarifications:send')) with check (status in ('pending', 'cancelled'));

create policy import_jobs_member on public.import_jobs for select to authenticated using (app.can_job_permission(job_id, 'import:run'));

-- Hiring workflow
create policy shortlists_select on public.shortlists for select to authenticated using (app.has_permission(org_id, 'applications:view') and (job_id is null or app.can_access_job(job_id)));
create policy shortlists_write on public.shortlists for all to authenticated
  using (app.has_permission(org_id, 'applications:move') and (job_id is null or app.can_access_job(job_id)))
  with check (app.has_permission(org_id, 'applications:move') and (job_id is null or app.can_access_job(job_id)));

create policy saved_filters_own on public.saved_filters for all to authenticated
  using (user_id = (select auth.uid()) and app.member_role(org_id) is not null)
  with check (user_id = (select auth.uid()) and app.member_role(org_id) is not null);

create policy interviews_employer on public.interviews for select to authenticated using (app.can_job_permission(job_id, 'applications:view'));
create policy interviews_candidate on public.interviews for select to authenticated using (candidate_id = app.current_candidate_id());
create policy interviews_manage_insert on public.interviews for insert to authenticated with check (app.can_job_permission(job_id, 'interviews:manage') and calendar_sync = 'not_connected');
create policy interviews_manage_update on public.interviews for update to authenticated
  using (app.can_job_permission(job_id, 'interviews:manage')) with check (app.can_job_permission(job_id, 'interviews:manage'));

create policy feedback_employer on public.interview_feedback for select to authenticated using (
  exists (select 1 from public.interviews i where i.id = interview_id and app.can_job_permission(i.job_id, 'applications:view')));
create policy feedback_insert on public.interview_feedback for insert to authenticated with check (
  author_id = (select auth.uid()) and exists (select 1 from public.interviews i where i.id = interview_id and app.can_job_permission(i.job_id, 'feedback:write')));

-- Marketplace
create policy talent_pools_member on public.talent_pools for all to authenticated
  using (app.has_permission(org_id, 'marketplace:search')) with check (app.has_permission(org_id, 'marketplace:search'));
create policy talent_pool_members_member on public.talent_pool_members for all to authenticated
  using (exists (select 1 from public.talent_pools p where p.id = pool_id and app.has_permission(p.org_id, 'marketplace:search')))
  with check (exists (select 1 from public.talent_pools p where p.id = pool_id and app.has_permission(p.org_id, 'marketplace:search')));

create policy candidate_invitations_employer on public.candidate_invitations for select to authenticated using (app.has_permission(org_id, 'marketplace:search'));
create policy candidate_invitations_candidate on public.candidate_invitations for select to authenticated using (candidate_id = app.current_candidate_id());

-- Planning
create policy hiring_scenarios_member on public.hiring_scenarios for all to authenticated
  using (app.can_job_permission(job_id, 'scenarios:run')) with check (app.can_job_permission(job_id, 'scenarios:run') and applied_at is null);

-- Billing: readable by members, written only by the server.
create policy subscription_plans_public on public.subscription_plans for select to anon, authenticated using (true);
create policy subscriptions_member on public.subscriptions for select to authenticated using (app.member_role(org_id) is not null);
create policy invoices_billing on public.invoices for select to authenticated using (app.has_permission(org_id, 'billing:manage'));
create policy usage_events_member on public.usage_events for select to authenticated using (app.member_role(org_id) is not null);

-- Operations
create policy notifications_own on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy notifications_mark_read on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy audit_logs_admin on public.audit_logs for select to authenticated using (org_id is not null and app.has_permission(org_id, 'team:manage'));
create policy data_access_admin on public.data_access_logs for select to authenticated using (app.has_permission(org_id, 'team:manage'));
-- Candidates can see which organisations accessed their data and why.
create policy data_access_candidate on public.data_access_logs for select to authenticated using (candidate_id = app.current_candidate_id());

create policy deletion_requests_own on public.deletion_requests for select to authenticated using (user_id = (select auth.uid()));
create policy deletion_requests_insert on public.deletion_requests for insert to authenticated with check (
  user_id = (select auth.uid()) and (candidate_id is null or candidate_id = app.current_candidate_id()));

-- ---------------------------------------------------------------------------
-- Public job postings (anonymous apply pages)
-- ---------------------------------------------------------------------------

-- Runs with the view owner's rights on purpose: exposes only open jobs and only
-- the columns a job advert needs (no internal reference, hiring manager or plan).
create view public.public_job_postings with (security_barrier = true) as
  select j.id, j.slug, j.org_id, o.name as org_name, j.title, j.department, j.industry, j.employment_type, j.positions,
         j.description, j.responsibilities, j.location, j.arrangement, j.salary, j.weekly_hours, j.contract_duration,
         j.start_date, j.deadline, j.requirements, j.questions, j.published_at
  from public.jobs j
  join public.organisations o on o.id = j.org_id
  where j.status = 'open';
grant select on public.public_job_postings to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Marketplace search: opt-in candidates only, preview columns only.
-- ---------------------------------------------------------------------------

create function public.marketplace_previews(p_org text, p_limit integer default 60)
returns table (
  candidate_id text,
  headline text,
  city text,
  country text,
  years_experience numeric,
  skills text[],
  search_status public.search_status,
  availability jsonb,
  employment_types jsonb,
  arrangements jsonb,
  profile_updated_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_permission(p_org, 'marketplace:search') then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if not app.org_has_feature(p_org, 'marketplace_discovery') then
    raise exception 'Talent marketplace discovery is not included in the current plan' using errcode = 'P0001';
  end if;
  return query
    select c.id, c.headline, c.location ->> 'city', c.location ->> 'country', c.years_experience, c.skills, c.search_status,
           c.availability, c.preferences -> 'employmentTypes', c.preferences -> 'arrangements', c.profile_updated_at
    from public.candidates c
    where c.marketplace_discoverable and not c.marketplace_paused and not c.applicant_only
      and not (p_org = any (c.hidden_org_ids))
    order by c.profile_updated_at desc
    limit least(greatest(p_limit, 1), 200);
end;
$$;
revoke all on function public.marketplace_previews(text, integer) from public, anon;
grant execute on function public.marketplace_previews(text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Platform administration: aggregates only.
-- ---------------------------------------------------------------------------

create function public.platform_overview()
returns table (org_id text, org_name text, plan public.plan_id, status public.subscription_status, members bigint, open_jobs bigint, applications_this_month bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  return query
    select o.id, o.name, s.plan_id, s.status,
           (select count(*) from public.org_members m where m.org_id = o.id),
           (select count(*) from public.jobs j where j.org_id = o.id and j.status = 'open'),
           (select count(*) from public.applications a where a.org_id = o.id and a.applied_at >= date_trunc('month', now()))
    from public.organisations o
    left join public.subscriptions s on s.org_id = o.id
    order by o.name;
end;
$$;
revoke all on function public.platform_overview() from public, anon;
grant execute on function public.platform_overview() to authenticated;

revoke all on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Storage: private bucket, no client policies. Downloads go through an
-- access-checked server route that issues short-lived signed URLs.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('application-documents', 'application-documents', false, 5242880,
        array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

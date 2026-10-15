-- Team access on permission sets (mirrors src/lib/access).
--
-- * Each organisation has named permission sets; every member except the
--   account owner (role = 'owner') is assigned one. Editing a set changes
--   access for everyone in it. Members without a set fall back to the role map.
-- * Members can be limited to locations (the job's location city).
-- * Authorised representatives can contact Matchbase Support for the business.
-- * Personal passcodes are stored hashed in tables no client role can read;
--   the server verifies them with the service role.

-- Full access gains locations:assign; recruiters and hiring managers are unchanged.
create or replace function app.role_permissions(r public.org_role) returns text[]
language sql immutable set search_path = '' as $$
  select case r
    when 'owner' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'scenarios:apply','marketplace:search','marketplace:invite','import:run','export:run',
      'analytics:view','team:manage','locations:assign','billing:manage','settings:manage']
    when 'admin' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'scenarios:apply','marketplace:search','marketplace:invite','import:run','export:run',
      'analytics:view','team:manage','locations:assign','settings:manage']
    when 'recruiter' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
      'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
      'marketplace:search','marketplace:invite','import:run','export:run','analytics:view']
    when 'hiring_manager' then array[
      'jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','notes:write','feedback:write',
      'interviews:manage','scenarios:run','analytics:view']
  end
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.permission_sets (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 40),
  description text not null default '' check (char_length(description) <= 160),
  level text not null check (level in ('standard', 'enhanced', 'full')),
  permissions text[] not null default '{}',
  assigned_jobs_only boolean not null default false,
  built_in text check (built_in in ('full_access', 'recruiter', 'hiring_manager')),
  created_at timestamptz not null default now(),
  unique (org_id, name)
);
create index permission_sets_org_idx on public.permission_sets (org_id);

alter table public.org_members
  add column permission_set_id text references public.permission_sets (id) on delete restrict,
  -- null = all locations
  add column locations text[],
  add column authorised_representative boolean not null default false,
  add column phone text check (phone is null or char_length(phone) <= 30),
  add column legal_name text check (legal_name is null or char_length(legal_name) <= 120);

alter table public.org_invitations
  add column permission_set_id text references public.permission_sets (id) on delete cascade,
  add column locations text[],
  add column authorised_representative boolean not null default false,
  add column phone text check (phone is null or char_length(phone) <= 30),
  add column legal_name text check (legal_name is null or char_length(legal_name) <= 120);

create table public.member_passcodes (
  member_id text primary key references public.org_members (id) on delete cascade,
  passcode_hash text not null,
  failures integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create table public.invitation_passcodes (
  invitation_id text primary key references public.org_invitations (id) on delete cascade,
  passcode_hash text not null
);

-- ---------------------------------------------------------------------------
-- Permission helpers
-- ---------------------------------------------------------------------------

-- Effective permissions of the signed-in member.
create function app.member_permissions(p_org text) returns text[]
language sql stable security definer set search_path = '' as $$
  select case when m.role = 'owner' then app.role_permissions('owner')
              else coalesce(ps.permissions, app.role_permissions(m.role)) end
  from public.org_members m
  left join public.permission_sets ps on ps.id = m.permission_set_id and ps.org_id = m.org_id
  where m.org_id = p_org and m.user_id = (select auth.uid())
$$;

create or replace function app.has_permission(p_org text, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_perm = any (app.member_permissions(p_org)), false)
$$;

create function app.assigned_jobs_only(p_member public.org_members) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_member.role = 'owner' then false
              else coalesce((select ps.assigned_jobs_only from public.permission_sets ps where ps.id = p_member.permission_set_id), p_member.role = 'hiring_manager') end
$$;

create function app.location_allowed(p_member public.org_members, p_location jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_member.role = 'owner' or p_member.locations is null
    or coalesce(lower(p_location ->> 'city') = any (select lower(l) from unnest(p_member.locations) l), false)
$$;

create function app.member_sees_job(p_member public.org_members, p_job text, p_location jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select (not app.assigned_jobs_only(p_member) or p_job = any (p_member.assigned_job_ids)) and app.location_allowed(p_member, p_location)
$$;

create or replace function app.can_access_job(p_job text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.jobs j
    join public.org_members m on m.org_id = j.org_id and m.user_id = (select auth.uid())
    where j.id = p_job and app.member_sees_job(m, j.id, j.location)
  )
$$;

create or replace function app.can_job_permission(p_job text, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.jobs j
    join public.org_members m on m.org_id = j.org_id and m.user_id = (select auth.uid())
    where j.id = p_job
      and app.member_sees_job(m, j.id, j.location)
      and p_perm = any (app.member_permissions(j.org_id))
  )
$$;

-- Row-local variant for policies on jobs itself (works for rows being inserted).
create function app.can_access_org_job(p_org text, p_job text, p_location jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org and m.user_id = (select auth.uid()) and app.member_sees_job(m, p_job, p_location)
  )
$$;

create function app.can_use_location(p_org text, p_location jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org and m.user_id = (select auth.uid()) and app.location_allowed(m, p_location)
  )
$$;

drop policy jobs_select on public.jobs;
drop policy jobs_insert on public.jobs;
drop policy jobs_update on public.jobs;
create policy jobs_select on public.jobs for select to authenticated using (app.can_access_org_job(org_id, id, location));
create policy jobs_insert on public.jobs for insert to authenticated
  with check (app.has_permission(org_id, 'jobs:create') and app.can_use_location(org_id, location));
create policy jobs_update on public.jobs for update to authenticated
  using (app.can_access_org_job(org_id, id, location) and app.has_permission(org_id, 'jobs:edit'))
  with check (app.has_permission(org_id, 'jobs:edit') and app.can_use_location(org_id, location));

-- Assigned-jobs-only members keep access to jobs they create.
create or replace function app.assign_job_to_creating_hiring_manager() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then
    update public.org_members m
      set assigned_job_ids = array_append(m.assigned_job_ids, new.id)
      where m.org_id = new.org_id and m.user_id = (select auth.uid())
        and app.assigned_jobs_only(m) and not (new.id = any (m.assigned_job_ids));
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Integrity: who may grant what
-- ---------------------------------------------------------------------------

-- Only account owners can create or change sets that include billing, and Full access is fixed.
create function app.guard_permission_set() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    return coalesce(new, old);
  end if;
  if tg_op <> 'INSERT' and old.built_in = 'full_access' then
    raise exception 'Full access can''t be changed' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' and old.built_in is not null then
    raise exception 'Built-in permission sets can''t be deleted' using errcode = '42501';
  end if;
  if app.member_role(coalesce(new.org_id, old.org_id)) <> 'owner'
     and ((tg_op <> 'DELETE' and 'billing:manage' = any (new.permissions)) or (tg_op <> 'INSERT' and 'billing:manage' = any (old.permissions))) then
    raise exception 'Only an account owner can manage permission sets that include billing' using errcode = '42501';
  end if;
  if tg_op <> 'DELETE' and app.member_role(new.org_id) <> 'owner'
     and exists (select 1 from unnest(new.permissions) p where not app.has_permission(new.org_id, p)) then
    raise exception 'You can''t grant permissions you don''t have' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger permission_sets_guard before insert or update or delete on public.permission_sets
  for each row execute function app.guard_permission_set();

-- Only account owners can give someone a set with billing; Full access sets make the member an authorised representative.
create function app.guard_member_access() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  perms text[];
begin
  select ps.permissions into perms from public.permission_sets ps where ps.id = new.permission_set_id;
  if new.permission_set_id is not null and not exists (select 1 from public.permission_sets ps where ps.id = new.permission_set_id and ps.org_id = new.org_id) then
    raise exception 'Permission set belongs to another organisation';
  end if;
  if (select auth.uid()) is not null and new.permission_set_id is distinct from old.permission_set_id
     and 'billing:manage' = any (coalesce(perms, '{}')) and app.member_role(new.org_id) <> 'owner' then
    raise exception 'Only an account owner can give someone billing access' using errcode = '42501';
  end if;
  if new.role = 'owner' or app.role_permissions('admin') <@ coalesce(perms, '{}') then
    new.authorised_representative := true;
  end if;
  return new;
end;
$$;
create trigger org_members_access_guard before update on public.org_members
  for each row execute function app.guard_member_access();

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------

alter table public.permission_sets enable row level security;
alter table public.member_passcodes enable row level security;
alter table public.invitation_passcodes enable row level security;

grant select, insert, update (name, description, level, permissions, assigned_jobs_only), delete on public.permission_sets to authenticated;
grant update (permission_set_id, locations, authorised_representative, phone, legal_name) on public.org_members to authenticated;
grant insert (permission_set_id, locations, authorised_representative, phone, legal_name) on public.org_invitations to authenticated;
-- Passcode hashes are server-only: no grants and no policies for client roles.
revoke all on public.member_passcodes, public.invitation_passcodes from anon, authenticated;

create policy permission_sets_member on public.permission_sets for select to authenticated using (app.member_role(org_id) is not null);
create policy permission_sets_insert on public.permission_sets for insert to authenticated with check (app.has_permission(org_id, 'team:manage') and built_in is null);
create policy permission_sets_update on public.permission_sets for update to authenticated
  using (app.has_permission(org_id, 'team:manage')) with check (app.has_permission(org_id, 'team:manage'));
create policy permission_sets_delete on public.permission_sets for delete to authenticated using (app.has_permission(org_id, 'team:manage'));

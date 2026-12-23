-- Teams workspaces: stores/sites with location, timezone and industry.
-- Shareable workspace invite links, and invitation workspace targeting.

alter table public.org_workplaces add column if not exists location text;
alter table public.org_workplaces add column if not exists timezone text;
alter table public.org_workplaces add column if not exists industry text;

alter table public.org_workplaces drop constraint if exists org_workplaces_industry_chk;
alter table public.org_workplaces
  add constraint org_workplaces_industry_chk
  check (industry is null or industry in ('retail', 'hospitality', 'restaurants', 'other'));

grant insert (id, org_id, label, location, timezone, industry),
      update (label, location, timezone, industry)
  on public.org_workplaces to authenticated;

alter table public.employment_invitations add column if not exists workplace_id text;

drop index if exists employment_invitations_one_pending_uq;
create unique index if not exists employment_invitations_one_pending_workspace_uq
  on public.employment_invitations (org_id, candidate_id, (coalesce(workplace_id, '')))
  where status = 'pending';

create table if not exists public.workspace_invites (
  id text primary key,
  org_id text not null references public.organisations(id) on delete cascade,
  workplace_id text not null,
  token text not null unique,
  role_title text not null default 'Team member',
  message text not null default '',
  status text not null check (status in ('pending', 'accepted', 'declined', 'joined', 'withdrawn', 'expired')),
  sent_by uuid not null references public.profiles(id),
  expires_at timestamptz,
  accepted_at timestamptz,
  accepted_user_id uuid references public.profiles(id) on delete set null,
  declined_at timestamptz,
  joined_at timestamptz,
  employment_id text references public.employees(id) on delete set null,
  version integer not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists workspace_invites_org_workplace_idx
  on public.workspace_invites (org_id, workplace_id, status);
create index if not exists workspace_invites_token_idx
  on public.workspace_invites (token);

alter table public.workspace_invites enable row level security;
revoke all on public.workspace_invites from anon, authenticated;
grant select, insert, update on public.workspace_invites to authenticated;

create policy workspace_invites_org_read on public.workspace_invites for select to authenticated
  using (exists (
    select 1 from public.org_members m
    where m.org_id = workspace_invites.org_id and m.user_id = (select auth.uid())
  ));

create policy workspace_invites_self_read on public.workspace_invites for select to authenticated
  using (accepted_user_id = (select auth.uid()));

grant all on public.workspace_invites to service_role;
grant select (location, timezone, industry) on public.org_workplaces to authenticated, service_role;
grant insert (workplace_id), update (workplace_id) on public.employment_invitations to authenticated, service_role;

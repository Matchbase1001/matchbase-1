-- Employment invitations: an employer invites a candidate to JOIN the company
-- (distinct from candidate_invitations, which invite an application to a job).
-- Acceptance creates exactly one employee (onboarding state); roster/payroll
-- readiness remain separate explicit steps. Mirrors
-- src/lib/domain/workforce.ts EmploymentInvitation.

alter table public.employees add column if not exists source_invitation_id text;
create unique index if not exists employees_source_invitation_uq on public.employees (source_invitation_id) where source_invitation_id is not null;

create table public.employment_invitations (
  id text primary key,
  org_id text not null references public.organisations(id) on delete cascade,
  candidate_id text not null references public.candidates(id) on delete cascade,
  job_id text references public.jobs(id) on delete set null,
  role_title text not null,
  message text not null default '',
  status text not null check (status in ('pending','accepted','declined','expired','withdrawn')),
  sent_by uuid not null references public.profiles(id),
  expires_at timestamptz not null,
  responded_at timestamptz,
  employment_id text references public.employees(id) on delete set null,
  version integer not null default 1,
  created_at timestamptz not null default now()
);

-- At most one live (pending) invitation per employer+candidate.
create unique index if not exists employment_invitations_one_pending_uq
  on public.employment_invitations (org_id, candidate_id) where status = 'pending';
create index if not exists employment_invitations_candidate_idx on public.employment_invitations (candidate_id, status);

alter table public.employment_invitations enable row level security;
revoke all on public.employment_invitations from anon, authenticated;
grant select, insert, update on public.employment_invitations to authenticated;

-- Employer org members can see invitations for their organisation.
create policy employment_invitations_org_read on public.employment_invitations for select to authenticated
  using (exists (select 1 from public.org_members m where m.org_id = employment_invitations.org_id and m.user_id = (select auth.uid())));
-- The invited candidate can see invitations addressed to them.
create policy employment_invitations_self_read on public.employment_invitations for select to authenticated
  using (exists (select 1 from public.candidates c where c.id = employment_invitations.candidate_id and c.user_id = (select auth.uid())));

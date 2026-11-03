-- Trust upgrade: organisation claims + publish only when business_verified.
-- Pending claims never reserve an ABN. Exclusive ABN remains unique for verified orgs.

create type public.org_claim_status as enum ('pending', 'approved', 'rejected', 'closed');

-- Identity is public.profiles (uuid → auth.users), not a public.users table.
create table if not exists public.organisation_claims (
  id text primary key default gen_random_uuid()::text,
  workspace_org_id text not null references public.organisations (id) on delete cascade,
  claimant_user_id uuid not null references public.profiles (id) on delete cascade,
  checked_abn text not null check (checked_abn ~ '^[0-9]{11}$'),
  submitted_name text not null check (char_length(submitted_name) between 1 and 200),
  trading_name text check (trading_name is null or char_length(trading_name) <= 80),
  status public.org_claim_status not null default 'pending',
  verified_org_id text references public.organisations (id) on delete set null,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz
);

create index organisation_claims_abn_idx on public.organisation_claims (checked_abn);
create index organisation_claims_workspace_idx on public.organisation_claims (workspace_org_id);
create index organisation_claims_pending_idx on public.organisation_claims (status) where status = 'pending';

alter table public.organisation_claims enable row level security;
-- Claims are staff-managed; members can read their own workspace claims.
grant select on public.organisation_claims to authenticated;
create policy organisation_claims_member_select on public.organisation_claims
  for select to authenticated
  using (app.member_role(workspace_org_id) is not null);

alter table public.organisations
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_reason text;

-- Tighten publish gate: only authority-verified organisations may open jobs.
create or replace function app.enforce_publish_legitimacy() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open') then
    if exists (
      select 1 from public.organisations o
      where o.id = new.org_id and o.suspended_at is not null
    ) then
      raise exception 'Employer account is suspended' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.organisations o
      where o.id = new.org_id and o.verification_status = 'business_verified'
    ) then
      raise exception 'Complete Matchbase employer verification to publish' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

comment on table public.organisation_claims is
  'Non-exclusive requests to represent a business. Pending rows never grant Organisation.abn or publish rights.';

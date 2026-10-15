-- Business details and legitimacy for employer organisations.
--
-- Signup checks the ABN with the Australian Business Register on the server
-- and can reach `abn_validated` at most. `business_verified` is set by
-- Matchbase staff (service role) only: clients have no update grant on any of
-- these columns, so an organisation can't verify itself.

create type public.org_verification_status as enum ('unverified', 'pending_review', 'abn_validated', 'business_verified', 'restricted');
create type public.org_verification_source as enum ('abr', 'manual');

alter table public.organisations
  add column abn text check (abn ~ '^[0-9]{11}$'),
  add column legal_name text check (char_length(legal_name) <= 200),
  add column trading_name text check (char_length(trading_name) <= 80),
  add column verification_status public.org_verification_status not null default 'unverified',
  add column verification_source public.org_verification_source not null default 'manual',
  add column verification_checked_at timestamptz,
  -- { reason, checkedAbn, confirmedName, matchKind, abr: { result, legalName, entityType, abnStatus, businessNames[] } }
  add column verification_summary jsonb not null default '{}';

-- One organisation per ABN. A second signup with the same ABN is created restricted, without the ABN.
create unique index organisations_abn_unique on public.organisations (abn) where abn is not null;

-- Demo organisations were checked by hand.
update public.organisations
  set verification_status = 'business_verified', verification_source = 'manual', verification_checked_at = now()
  where is_demo;

-- Workplaces (stores, sites) are separate from the legal entity: one ABN can run many.
create table public.org_workplaces (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 120),
  created_at timestamptz not null default now()
);
create index org_workplaces_org_idx on public.org_workplaces (org_id);

alter table public.org_workplaces enable row level security;
grant select, delete on public.org_workplaces to authenticated;
grant insert (org_id, label), update (label) on public.org_workplaces to authenticated;
create policy org_workplaces_member on public.org_workplaces for select to authenticated using (app.member_role(org_id) is not null);
create policy org_workplaces_insert on public.org_workplaces for insert to authenticated with check (app.has_permission(org_id, 'settings:manage'));
create policy org_workplaces_update on public.org_workplaces for update to authenticated
  using (app.has_permission(org_id, 'settings:manage')) with check (app.has_permission(org_id, 'settings:manage'));
create policy org_workplaces_delete on public.org_workplaces for delete to authenticated using (app.has_permission(org_id, 'settings:manage'));

-- Drafts are allowed in every state; only checked businesses can open a job.
create function app.enforce_publish_legitimacy() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open')
     and not exists (
       select 1 from public.organisations o
       where o.id = new.org_id and o.verification_status in ('abn_validated', 'business_verified')
     ) then
    raise exception 'Publishing opens once your business details are checked' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger jobs_publish_legitimacy before insert or update of status on public.jobs
  for each row execute function app.enforce_publish_legitimacy();

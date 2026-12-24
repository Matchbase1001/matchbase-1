-- Reference checks: referees answer through a signed link. Server only.
create table if not exists public.reference_checks (
  id text primary key,
  org_id text not null,
  application_id text not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists reference_checks_app_idx on public.reference_checks (org_id, application_id);
alter table public.reference_checks enable row level security;

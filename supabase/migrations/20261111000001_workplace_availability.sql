-- Workplace availability is stored on the employment, not the candidate profile.
-- Row access is closed until a reviewed policy is added. Not applied from this change.

alter table public.employees
  add column if not exists availability_submitted_at timestamptz;

create table if not exists public.availability_requests (
  id text primary key,
  org_id text not null references public.organisations (id) on delete cascade,
  employment_id text not null references public.employees (id) on delete cascade,
  requested_by text not null,
  status text not null check (status in ('pending', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  cancelled_at timestamptz
);

create unique index if not exists availability_requests_one_pending
  on public.availability_requests (employment_id)
  where status = 'pending';

alter table public.availability_requests enable row level security;

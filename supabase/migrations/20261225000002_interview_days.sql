-- Interview days employers open for self-booking. Server only.
create table if not exists public.interview_days (
  id text primary key,
  org_id text not null,
  job_id text not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists interview_days_job_idx on public.interview_days (org_id, job_id);
alter table public.interview_days enable row level security;

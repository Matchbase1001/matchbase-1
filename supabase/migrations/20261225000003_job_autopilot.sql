-- Hiring Autopilot settings per job. Server only.
create table if not exists public.job_autopilot (
  job_id text primary key,
  org_id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.job_autopilot enable row level security;

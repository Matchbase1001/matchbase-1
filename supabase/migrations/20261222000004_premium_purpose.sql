-- Cover letters on applications, resume critiques, and daily interview-practice usage.
-- Do not apply this to production unless asked.

alter table public.application_documents drop constraint if exists application_documents_kind_check;
alter table public.application_documents
  add constraint application_documents_kind_check
  check (kind in ('resume', 'cover_letter', 'certificate', 'other'));

create table if not exists public.premium_resume_critiques (
  id text primary key,
  candidate_id text not null,
  user_id text not null,
  job_id text not null,
  resume_file_name text not null,
  body text not null,
  created_at timestamptz not null
);

create table if not exists public.premium_interview_daily_usage (
  id text primary key,
  candidate_id text not null,
  user_id text not null,
  day text not null,
  count integer not null default 0,
  updated_at timestamptz not null,
  unique (candidate_id, day)
);

alter table public.premium_interview_sessions
  add column if not exists questions jsonb,
  add column if not exists status text;

alter table public.premium_resume_critiques enable row level security;
alter table public.premium_interview_daily_usage enable row level security;

create policy premium_critiques_read on public.premium_resume_critiques
  for select using (user_id = auth.uid()::text);
create policy premium_interview_usage_read on public.premium_interview_daily_usage
  for select using (user_id = auth.uid()::text);

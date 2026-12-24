-- Interview-day check-ins (interviewer scans the applicant's QR). Server only.
create table if not exists public.interview_checkins (
  interview_id text primary key,
  org_id text not null,
  at timestamptz not null default now(),
  by_user text not null
);
alter table public.interview_checkins enable row level security;

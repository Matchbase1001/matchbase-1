-- Job-seeker Matchbase Premium. Organisation subscriptions are unchanged.
-- Writes go through the service role after the server has authorised the user.
-- Candidates may read their own rows. They cannot insert a subscription.

create table public.candidate_subscriptions (
  id text primary key,
  user_id text not null unique,
  candidate_id text not null,
  status text not null check (status in ('incomplete', 'active', 'past_due', 'canceled', 'expired')),
  interval text not null check (interval in ('month', 'year')),
  provider text not null check (provider in ('stripe', 'demo')),
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  cancel_at_period_end boolean not null default false,
  stripe_customer_id text,
  stripe_subscription_id text,
  sponsor_org_id text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table public.candidate_invoices (
  id text primary key,
  user_id text not null,
  subscription_id text not null,
  amount_cents integer not null,
  currency text not null,
  status text not null check (status in ('paid', 'open', 'void', 'uncollectible')),
  period_label text not null,
  stripe_invoice_id text,
  issued_at timestamptz not null
);

create table if not exists public.stripe_events (
  id text primary key,
  type text not null,
  processed_at timestamptz not null
);

create table public.premium_resume_documents (
  id text primary key,
  candidate_id text not null,
  user_id text not null,
  name text not null,
  template_id text not null,
  kind text not null,
  job_id text,
  summary text not null,
  sections jsonb not null,
  customised boolean not null default false,
  source_profile_updated_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table public.premium_cover_letters (
  id text primary key,
  candidate_id text not null,
  user_id text not null,
  name text not null,
  job_id text,
  tone text not null,
  body text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table public.premium_interview_sessions (
  id text primary key,
  candidate_id text not null,
  user_id text not null,
  job_id text,
  title text not null,
  turns jsonb not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table public.premium_career_goals (
  id text primary key,
  candidate_id text not null,
  user_id text not null,
  target_title text not null,
  notes text not null default '',
  updated_at timestamptz not null
);

create table public.premium_saved_searches (
  id text primary key,
  candidate_id text not null,
  user_id text not null,
  name text not null,
  query jsonb not null,
  created_at timestamptz not null
);

create table public.premium_job_alert_profiles (
  id text primary key,
  candidate_id text not null,
  user_id text not null,
  name text not null,
  paused boolean not null default false,
  frequency text not null,
  prefs jsonb not null,
  notified_job_ids text[] not null default '{}',
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table public.premium_job_signals (
  id text primary key,
  candidate_id text not null,
  job_id text not null,
  kind text not null,
  at timestamptz not null,
  unique (candidate_id, job_id)
);

create table public.premium_ai_usage (
  id text primary key,
  candidate_id text not null,
  user_id text not null,
  feature text not null,
  at timestamptz not null
);

create table public.premium_match_notes (
  id text primary key,
  candidate_id text not null,
  user_id text not null,
  job_id text not null,
  category text not null,
  note text not null,
  created_at timestamptz not null
);

alter table public.candidate_subscriptions enable row level security;
alter table public.candidate_invoices enable row level security;
alter table public.stripe_events enable row level security;
alter table public.premium_resume_documents enable row level security;
alter table public.premium_cover_letters enable row level security;
alter table public.premium_interview_sessions enable row level security;
alter table public.premium_career_goals enable row level security;
alter table public.premium_saved_searches enable row level security;
alter table public.premium_job_alert_profiles enable row level security;
alter table public.premium_job_signals enable row level security;
alter table public.premium_ai_usage enable row level security;
alter table public.premium_match_notes enable row level security;

-- Read own rows only. No insert/update/delete policies: the service role writes
-- after the server checks the session. stripe_events has no candidate policy.
create policy candidate_subscriptions_read on public.candidate_subscriptions for select using (user_id = auth.uid()::text);
create policy candidate_invoices_read on public.candidate_invoices for select using (user_id = auth.uid()::text);
create policy premium_resumes_read on public.premium_resume_documents for select using (user_id = auth.uid()::text);
create policy premium_letters_read on public.premium_cover_letters for select using (user_id = auth.uid()::text);
create policy premium_interviews_read on public.premium_interview_sessions for select using (user_id = auth.uid()::text);
create policy premium_goals_read on public.premium_career_goals for select using (user_id = auth.uid()::text);
create policy premium_searches_read on public.premium_saved_searches for select using (user_id = auth.uid()::text);
create policy premium_alerts_read on public.premium_job_alert_profiles for select using (user_id = auth.uid()::text);
create policy premium_signals_read on public.premium_job_signals for select using (
  exists (
    select 1 from public.candidates c
    where c.id = premium_job_signals.candidate_id and c.user_id = auth.uid()
  )
);
create policy premium_usage_read on public.premium_ai_usage for select using (user_id = auth.uid()::text);
create policy premium_notes_read on public.premium_match_notes for select using (user_id = auth.uid()::text);

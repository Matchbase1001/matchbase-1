-- Matchbase schema.
-- Mirrors src/lib/domain/types.ts. IDs are text so application-generated,
-- prefixed IDs (e.g. "job_…") and database-generated UUIDs can coexist.
-- User references are auth.users UUIDs.

create extension if not exists citext;

create schema if not exists app;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

create type public.org_role as enum ('owner', 'admin', 'recruiter', 'hiring_manager');
create type public.plan_id as enum ('free', 'growth', 'business', 'enterprise');
create type public.job_status as enum ('draft', 'open', 'paused', 'closed');
create type public.employment_type as enum ('full_time', 'part_time', 'casual', 'contract', 'temporary', 'internship', 'other');
create type public.work_arrangement as enum ('onsite', 'hybrid', 'remote');
create type public.pipeline_stage as enum ('applied', 'screening', 'clarification', 'ready_for_review', 'shortlisted', 'interview', 'offer', 'hired', 'closed');
create type public.application_source as enum ('hosted_form', 'csv_import', 'marketplace_invite', 'seek', 'indeed', 'linkedin', 'referral', 'website', 'qr_code');
create type public.essential_outcome as enum ('meets', 'does_not_meet', 'insufficient_info', 'needs_review');
create type public.search_status as enum ('actively_looking', 'open_to_opportunities', 'not_looking', 'temporarily_unavailable');
create type public.consent_type as enum ('marketplace_discovery', 'application_processing', 'marketing_email', 'clarification_messages');
create type public.clarification_status as enum ('pending', 'answered', 'expired', 'cancelled', 'declined');
create type public.clarification_answer_type as enum ('yes_no', 'number', 'date', 'text', 'choice', 'money');
create type public.interview_format as enum ('video', 'phone', 'onsite');
create type public.interview_status as enum ('proposed', 'confirmed', 'reschedule_requested', 'completed', 'cancelled');
create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'canceled');
create type public.billing_provider as enum ('mock', 'stripe');
-- ---------------------------------------------------------------------------
-- Identity & organisations
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email citext not null unique,
  name text not null check (char_length(name) between 1 and 120),
  platform_role text check (platform_role in ('platform_admin')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.organisations (
  id text primary key default gen_random_uuid()::text,
  name text not null check (char_length(name) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  industry text not null default '',
  headquarters text not null default '',
  -- { defaultCurrency, timezone, clarificationAutopilot, clarificationResponseDays, clarificationMaxReminders, pipelineStages[] }
  settings jsonb not null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.org_members (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.org_role not null,
  title text not null default '',
  -- Hiring managers only see these jobs. Empty for other roles.
  assigned_job_ids text[] not null default '{}',
  joined_at timestamptz not null default now(),
  unique (org_id, user_id)
);
create index org_members_user_idx on public.org_members (user_id);

create table public.org_invitations (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  email citext not null,
  role public.org_role not null,
  title text,
  assigned_job_ids text[] not null default '{}',
  invited_by uuid references public.profiles (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  expires_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now()
);
create unique index org_invitations_pending_uq on public.org_invitations (org_id, email) where status = 'pending';

-- ---------------------------------------------------------------------------
-- Jobs
-- ---------------------------------------------------------------------------

create table public.jobs (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  slug text not null unique,
  title text not null check (char_length(title) between 2 and 120),
  department text not null default '',
  industry text not null default '',
  employment_type public.employment_type not null,
  positions integer not null default 1 check (positions between 1 and 500),
  description text not null default '',
  responsibilities text[] not null default '{}',
  location jsonb not null,            -- { lat, lng, label, city, country }
  arrangement public.work_arrangement not null,
  salary jsonb not null,              -- { min, max, currency, period }
  weekly_hours jsonb not null,        -- { min, max }
  contract_duration text,
  start_date date,
  deadline date,
  hiring_manager_id uuid references public.profiles (id) on delete set null,
  reference text,
  status public.job_status not null default 'draft',
  requirements jsonb not null default '[]',   -- Requirement[]
  requirements_version integer not null default 1,
  questions jsonb not null default '[]',      -- ApplicationQuestion[]
  marketplace_visible boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index jobs_org_status_idx on public.jobs (org_id, status);

-- ---------------------------------------------------------------------------
-- Candidates
-- ---------------------------------------------------------------------------

create table public.candidates (
  id text primary key default gen_random_uuid()::text,
  user_id uuid unique references public.profiles (id) on delete set null,
  full_name text not null,
  preferred_name text not null default '',
  email citext not null,
  phone text,
  location jsonb not null,
  headline text not null default '',
  summary text not null default '',
  search_status public.search_status not null default 'open_to_opportunities',
  experience jsonb not null default '[]',
  skills text[] not null default '{}',
  education jsonb not null default '[]',
  interests text[] not null default '{}',
  qualifications jsonb not null default '[]',
  years_experience numeric(4, 1) not null default 0,
  availability jsonb not null,
  preferences jsonb not null,
  work_rights boolean,
  work_rights_text text,
  marketplace_discoverable boolean not null default false,
  marketplace_paused boolean not null default false,
  hidden_org_ids text[] not null default '{}',
  notification_prefs jsonb not null,
  applicant_only boolean not null default false,
  is_demo boolean not null default false,
  profile_updated_at timestamptz not null default now(),
  availability_updated_at timestamptz not null default now(),
  salary_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index candidates_discoverable_idx on public.candidates (marketplace_discoverable) where marketplace_discoverable and not marketplace_paused;
create index candidates_email_idx on public.candidates (email);

-- Profile resume. Visible only to the candidate; a copy is written onto an application when they apply.
create table public.candidate_resumes (
  candidate_id text primary key references public.candidates (id) on delete cascade,
  id text not null,
  file_name text not null,
  mime_type text not null check (mime_type in ('application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  storage_key text not null unique,
  uploaded_at timestamptz not null default now()
);

-- Profile photo. The candidate uploads it; an employer can read it only after this person applies to a job they can view. Not used for matching.
create table public.candidate_photos (
  candidate_id text primary key references public.candidates (id) on delete cascade,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 2097152),
  storage_key text not null unique,
  uploaded_at timestamptz not null default now()
);

-- One chat room per organisation and candidate. Messages are not used for matching.
create table public.conversations (
  id text primary key,
  org_id text not null references public.organisations (id) on delete cascade,
  candidate_id text not null references public.candidates (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, candidate_id)
);

create table public.conversation_messages (
  id text primary key,
  conversation_id text not null references public.conversations (id) on delete cascade,
  sender_user_id uuid not null references public.profiles (id),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index conversation_messages_thread_idx on public.conversation_messages (conversation_id, created_at);

-- Append-only consent history.
create table public.consent_events (
  id text primary key default gen_random_uuid()::text,
  candidate_id text not null references public.candidates (id) on delete cascade,
  type public.consent_type not null,
  granted boolean not null,
  context text not null,
  at timestamptz not null default now()
);
create index consent_events_candidate_idx on public.consent_events (candidate_id, at desc);

-- ---------------------------------------------------------------------------
-- Applications, matching, clarifications
-- ---------------------------------------------------------------------------

create table public.import_jobs (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  job_id text not null references public.jobs (id) on delete cascade,
  file_name text not null,
  status text not null check (status in ('completed', 'completed_with_errors', 'failed')),
  total_rows integer not null,
  imported_rows integer not null,
  duplicate_rows integer not null,
  error_rows integer not null,
  errors jsonb not null default '[]',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.applications (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  job_id text not null references public.jobs (id) on delete cascade,
  candidate_id text not null references public.candidates (id) on delete cascade,
  source public.application_source not null,
  stage public.pipeline_stage not null default 'applied',
  facts jsonb not null default '{}',     -- Facts snapshot with provenance per attribute
  answers jsonb not null default '{}',
  assigned_recruiter_id uuid references public.profiles (id) on delete set null,
  override jsonb,                        -- { decision, reason, by, at }
  marked_for_review boolean not null default false,
  import_job_id text references public.import_jobs (id) on delete set null,
  applied_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  first_reviewed_at timestamptz,
  unique (job_id, candidate_id)
);
create index applications_org_job_stage_idx on public.applications (org_id, job_id, stage);
create index applications_candidate_idx on public.applications (candidate_id);
create index applications_applied_idx on public.applications (org_id, applied_at desc);

create table public.application_stage_changes (
  id bigint generated always as identity primary key,
  application_id text not null references public.applications (id) on delete cascade,
  from_stage public.pipeline_stage,
  to_stage public.pipeline_stage not null,
  by uuid references public.profiles (id) on delete set null, -- null = system
  note text,
  at timestamptz not null default now()
);
create index application_stage_changes_app_idx on public.application_stage_changes (application_id, at);

create table public.application_notes (
  id text primary key default gen_random_uuid()::text,
  application_id text not null references public.applications (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  at timestamptz not null default now()
);
create index application_notes_app_idx on public.application_notes (application_id, at);

create table public.application_documents (
  id text primary key default gen_random_uuid()::text,
  application_id text not null references public.applications (id) on delete cascade,
  org_id text not null references public.organisations (id) on delete cascade,
  kind text not null check (kind in ('resume', 'certificate', 'other')),
  file_name text not null,
  mime_type text not null check (mime_type in ('application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  -- Key in the private "application-documents" bucket. Never a public URL.
  storage_key text not null unique,
  uploaded_at timestamptz not null default now()
);

create table public.match_results (
  application_id text primary key references public.applications (id) on delete cascade,
  org_id text not null references public.organisations (id) on delete cascade,
  job_id text not null references public.jobs (id) on delete cascade,
  requirements_version integer not null,
  essential public.essential_outcome not null,
  preference_score numeric(5, 2) check (preference_score between 0 and 100),
  preference_coverage numeric(4, 3) not null check (preference_coverage between 0 and 1),
  criteria jsonb not null,
  missing jsonb not null default '[]',
  compromises text[] not null default '{}',
  summary text not null,
  computed_at timestamptz not null default now()
);
create index match_results_job_outcome_idx on public.match_results (job_id, essential, preference_score desc);

create table public.matching_runs (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  job_id text not null references public.jobs (id) on delete cascade,
  requirements_version integer not null,
  trigger text not null check (trigger in ('requirements_changed', 'manual', 'clarification_answered', 'import', 'initial')),
  applications_evaluated integer not null,
  duration_ms integer not null,
  counts jsonb not null,
  at timestamptz not null default now()
);
create index matching_runs_job_idx on public.matching_runs (job_id, at desc);

create table public.clarification_requests (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  job_id text not null references public.jobs (id) on delete cascade,
  application_id text not null references public.applications (id) on delete cascade,
  candidate_id text not null references public.candidates (id) on delete cascade,
  requirement_id text not null,
  attribute text not null,
  question text not null,
  reason text not null,
  answer_type public.clarification_answer_type not null,
  options text[],
  slot jsonb,
  status public.clarification_status not null default 'pending',
  created_by uuid references public.profiles (id) on delete set null, -- null = autopilot
  created_by_autopilot boolean not null default false,
  due_at timestamptz not null,
  reminders_sent integer not null default 0,
  last_reminder_at timestamptz,
  response jsonb,          -- { value, answeredAt }
  outcome_change jsonb,    -- { before, after }
  created_at timestamptz not null default now()
);
create index clarification_requests_candidate_idx on public.clarification_requests (candidate_id, status);
create index clarification_requests_app_idx on public.clarification_requests (application_id);
create unique index clarification_requests_open_uq on public.clarification_requests (application_id, requirement_id, attribute) where status = 'pending';

-- ---------------------------------------------------------------------------
-- Hiring workflow
-- ---------------------------------------------------------------------------

create table public.shortlists (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  job_id text references public.jobs (id) on delete cascade,
  name text not null,
  application_ids text[] not null default '{}',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.saved_filters (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  query text not null,
  created_at timestamptz not null default now()
);

create table public.interviews (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  job_id text not null references public.jobs (id) on delete cascade,
  application_id text not null references public.applications (id) on delete cascade,
  candidate_id text not null references public.candidates (id) on delete cascade,
  scheduled_at timestamptz not null,
  duration_minutes integer not null check (duration_minutes between 10 and 480),
  timezone text not null,
  format public.interview_format not null,
  location_or_link text not null default '',
  interviewer_ids uuid[] not null default '{}',
  status public.interview_status not null default 'proposed',
  -- Always 'not_connected' until a calendar integration exists.
  calendar_sync text not null default 'not_connected' check (calendar_sync in ('not_connected', 'synced', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index interviews_org_time_idx on public.interviews (org_id, scheduled_at);
create index interviews_candidate_idx on public.interviews (candidate_id);

create table public.interview_feedback (
  id text primary key default gen_random_uuid()::text,
  interview_id text not null references public.interviews (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  recommendation text not null check (recommendation in ('strong_yes', 'yes', 'no', 'strong_no')),
  notes text not null default '',
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Marketplace (opt-in only)
-- ---------------------------------------------------------------------------

create table public.talent_pools (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  name text not null,
  description text not null default '',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.talent_pool_members (
  pool_id text not null references public.talent_pools (id) on delete cascade,
  candidate_id text not null references public.candidates (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (pool_id, candidate_id)
);

create table public.candidate_invitations (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  job_id text not null references public.jobs (id) on delete cascade,
  candidate_id text not null references public.candidates (id) on delete cascade,
  message text not null check (char_length(message) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'info_requested', 'expired')),
  sent_by uuid references public.profiles (id) on delete set null,
  sent_at timestamptz not null default now(),
  responded_at timestamptz,
  candidate_message text,
  unique (job_id, candidate_id)
);
create index candidate_invitations_candidate_idx on public.candidate_invitations (candidate_id, status);

-- ---------------------------------------------------------------------------
-- Planning
-- ---------------------------------------------------------------------------

-- Saved what-if scenarios. Never applied to the job automatically.
create table public.hiring_scenarios (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  job_id text not null references public.jobs (id) on delete cascade,
  name text not null,
  requirements jsonb not null,
  base_requirements_version integer not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  applied_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Billing (written only by the server / Stripe webhook)
-- ---------------------------------------------------------------------------

create table public.subscription_plans (
  id public.plan_id primary key,
  name text not null,
  price_monthly numeric(10, 2),
  currency text not null,
  limits jsonb not null,      -- { activeJobs, applicationsPerMonth, seats } (null = unlimited)
  features text[] not null,
  highlights text[] not null default '{}',
  stripe_price_id text
);

create table public.subscriptions (
  id text primary key default gen_random_uuid()::text,
  org_id text not null unique references public.organisations (id) on delete cascade,
  plan_id public.plan_id not null references public.subscription_plans (id),
  status public.subscription_status not null,
  provider public.billing_provider not null,
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  cancel_at_period_end boolean not null default false,
  trial_ends_at timestamptz,
  stripe_customer_id text unique,
  stripe_subscription_id text unique
);

create table public.invoices (
  id text primary key,
  org_id text not null references public.organisations (id) on delete cascade,
  amount numeric(12, 2) not null,
  currency text not null,
  status text not null check (status in ('paid', 'open', 'void')),
  period_label text not null,
  provider public.billing_provider not null,
  issued_at timestamptz not null
);
create index invoices_org_idx on public.invoices (org_id, issued_at desc);

create table public.usage_events (
  id bigint generated always as identity primary key,
  org_id text not null references public.organisations (id) on delete cascade,
  kind text not null check (kind in ('application_processed', 'matching_run', 'clarification_sent', 'ai_extraction')),
  quantity integer not null default 1,
  at timestamptz not null default now()
);
create index usage_events_org_idx on public.usage_events (org_id, kind, at);

-- Webhook idempotency.
create table public.stripe_events (
  id text primary key,
  type text not null,
  processed_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Operations
-- ---------------------------------------------------------------------------

create table public.notifications (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('clarification_request', 'clarification_answered', 'status_change', 'interview', 'invitation', 'system', 'match_update')),
  title text not null,
  body text not null,
  href text check (href is null or href like '/%'),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- Append-only (see triggers in the security migration).
create table public.audit_logs (
  id bigint generated always as identity primary key,
  org_id text references public.organisations (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null, -- null = system
  action text not null,
  target_type text not null,
  target_id text not null,
  detail text,
  at timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs (org_id, at desc);

create table public.data_access_logs (
  id bigint generated always as identity primary key,
  org_id text not null references public.organisations (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  candidate_id text not null references public.candidates (id) on delete cascade,
  purpose text not null check (purpose in ('marketplace_profile_view', 'application_review', 'export')),
  at timestamptz not null default now()
);
create index data_access_logs_candidate_idx on public.data_access_logs (candidate_id, at desc);

create table public.support_issues (
  id text primary key default gen_random_uuid()::text,
  org_id text references public.organisations (id) on delete set null,
  subject text not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  kind text not null check (kind in ('support', 'abuse_report')),
  created_at timestamptz not null default now()
);

create table public.deletion_requests (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null references public.profiles (id) on delete cascade,
  candidate_id text references public.candidates (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  requested_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------

create function app.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger jobs_touch before update on public.jobs for each row execute function app.touch_updated_at();
create trigger applications_touch before update on public.applications for each row execute function app.touch_updated_at();
create trigger interviews_touch before update on public.interviews for each row execute function app.touch_updated_at();

-- Bump requirements_version whenever requirements change so cached match results are invalidated.
create function app.bump_requirements_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.requirements is distinct from old.requirements and new.requirements_version = old.requirements_version then
    new.requirements_version := old.requirements_version + 1;
  end if;
  return new;
end;
$$;
create trigger jobs_requirements_version before update of requirements on public.jobs for each row execute function app.bump_requirements_version();

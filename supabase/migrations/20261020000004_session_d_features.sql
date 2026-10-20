-- Session D features: internal extra-hours requests, workplace team messaging,
-- candidate-owned entitlements and the application-assistant policy/queue.
-- Mirrors src/lib/domain/workforce.ts. Leave records stay in employees.leave
-- (jsonb); this migration only adds genuinely new tables.
-- Entitlements are written ONLY by server-side billing/grant flows; clients
-- can read their own rows but never insert/update them (no client paid flags).

create table public.extra_hours_requests (
  id text primary key,
  org_id text not null references public.organisations(id) on delete cascade,
  employee_id text not null references public.employees(id) on delete cascade,
  shift_id text not null references public.shift_demands(id) on delete cascade,
  status text not null check (status in ('pending','approved','declined','withdrawn','expired')),
  note text,
  decided_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.team_conversations (
  id text primary key,
  org_id text not null references public.organisations(id) on delete cascade,
  kind text not null check (kind in ('direct','workplace')),
  workplace_id text,
  title text,
  member_user_ids jsonb not null default '[]'::jsonb,
  messages jsonb not null default '[]'::jsonb,
  last_read_by jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_entitlements (
  id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('plus')),
  status text not null check (status in ('active','cancelled','expired','refunded')),
  starts_at timestamptz not null,
  ends_at timestamptz,
  source text not null check (source in ('stripe','manual_grant','trial')),
  created_at timestamptz not null default now()
);

create table public.auto_apply_policies (
  id text primary key,
  candidate_id text not null references public.candidates(id) on delete cascade,
  version integer not null default 1,
  enabled boolean not null default false,
  auto_submit_authorised boolean not null default false,
  threshold integer not null check (threshold between 0 and 100),
  role_keywords jsonb not null default '[]'::jsonb,
  min_hourly_cents integer,
  suburbs jsonb not null default '[]'::jsonb,
  employment_types jsonb not null default '[]'::jsonb,
  blocked_org_ids jsonb not null default '[]'::jsonb,
  daily_cap integer not null default 3,
  weekly_cap integer not null default 10,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.auto_apply_queue (
  id text primary key,
  policy_id text not null references public.auto_apply_policies(id) on delete cascade,
  policy_version integer not null,
  candidate_id text not null references public.candidates(id) on delete cascade,
  job_id text not null references public.jobs(id) on delete cascade,
  fit_score integer,
  decision text not null check (decision in ('queued','needs_review','submitted','skipped')),
  reasons jsonb not null default '[]'::jsonb,
  application_id text references public.applications(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists extra_hours_org_status_idx on public.extra_hours_requests (org_id, status);
create index if not exists team_conversations_org_idx on public.team_conversations (org_id);
create index if not exists user_entitlements_user_idx on public.user_entitlements (user_id, status);
create index if not exists auto_apply_queue_candidate_idx on public.auto_apply_queue (candidate_id, decision);

alter table public.extra_hours_requests enable row level security;
alter table public.team_conversations enable row level security;
alter table public.user_entitlements enable row level security;
alter table public.auto_apply_policies enable row level security;
alter table public.auto_apply_queue enable row level security;

revoke all on public.extra_hours_requests, public.team_conversations, public.user_entitlements, public.auto_apply_policies, public.auto_apply_queue from anon, authenticated;
grant select, insert, update, delete on public.extra_hours_requests, public.team_conversations, public.auto_apply_policies, public.auto_apply_queue to authenticated;
grant select on public.user_entitlements to authenticated;

-- Extra hours: org members manage; the employee reads their own requests.
create policy extra_hours_org_read on public.extra_hours_requests for select to authenticated
  using (exists (select 1 from public.org_members m where m.org_id = extra_hours_requests.org_id and m.user_id = (select auth.uid())));
create policy extra_hours_self_read on public.extra_hours_requests for select to authenticated
  using (exists (select 1 from public.employees e where e.id = extra_hours_requests.employee_id and e.user_id = (select auth.uid())));

-- Team chat: only conversation members can see a room at the database layer.
-- The application layer additionally re-checks ACTIVE employment / org
-- membership on every list/open/send so ended employments lose access even
-- though their historical membership row remains on the room.
create policy team_conversations_member_read on public.team_conversations for select to authenticated
  using (member_user_ids @> to_jsonb((select auth.uid())::text));

-- Entitlements: read your own only. Writes are service-role (billing) only.
create policy user_entitlements_self_read on public.user_entitlements for select to authenticated
  using (user_id = (select auth.uid()));

-- Application assistant: the candidate owns their policy and queue.
create policy auto_apply_policies_self on public.auto_apply_policies for select to authenticated
  using (exists (select 1 from public.candidates c where c.id = auto_apply_policies.candidate_id and c.user_id = (select auth.uid())));
create policy auto_apply_queue_self on public.auto_apply_queue for select to authenticated
  using (exists (select 1 from public.candidates c where c.id = auto_apply_queue.candidate_id and c.user_id = (select auth.uid())));

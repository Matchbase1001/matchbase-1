-- Durable in-app notifications + outbox (idempotent enqueue, retry/backoff, source resolve).
-- Email is never claimed delivered without a real provider acceptance id.

-- ---------------------------------------------------------------------------
-- notifications: workplace columns + durable dedupe
-- ---------------------------------------------------------------------------

alter table public.notifications
  add column if not exists section text
    check (section is null or section in ('job_search', 'my_job', 'hiring', 'workplace'));

alter table public.notifications
  add column if not exists action_required boolean not null default false;

alter table public.notifications
  add column if not exists source_key text;

alter table public.notifications
  add column if not exists idempotency_key text;

alter table public.notifications
  add column if not exists org_id text references public.organisations (id) on delete set null;

create unique index if not exists notifications_idempotency_uq
  on public.notifications (idempotency_key)
  where idempotency_key is not null;

create index if not exists notifications_source_idx
  on public.notifications (source_key)
  where source_key is not null;

create index if not exists notifications_org_idx
  on public.notifications (org_id, created_at desc)
  where org_id is not null;

-- Authenticated users may clear action_required when marking resolved locally
-- (server also clears via service role on source resolve).
grant update (read_at, action_required) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- notification_outbox: durable fan-out queue
-- ---------------------------------------------------------------------------

create table if not exists public.notification_outbox (
  id text primary key default gen_random_uuid()::text,
  org_id text references public.organisations (id) on delete set null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  href text check (href is null or href like '/%'),
  section text check (section is null or section in ('job_search', 'my_job', 'hiring', 'workplace')),
  action_required boolean not null default false,
  source_key text,
  idempotency_key text not null,
  channels text[] not null default array['in_app']::text[],
  delivery text not null default 'pending' check (delivery in (
    'pending',
    'in_app_created',
    'blocked_no_provider',
    'provider_accepted',
    'failed_retryable',
    'dead_letter',
    'cancelled',
    'suppressed_prefs'
  )),
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  last_error text,
  notification_id text references public.notifications (id) on delete set null,
  provider_message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (idempotency_key)
);

create index if not exists notification_outbox_due_idx
  on public.notification_outbox (delivery, coalesce(next_attempt_at, created_at))
  where delivery in ('pending', 'failed_retryable');

create index if not exists notification_outbox_source_idx
  on public.notification_outbox (source_key)
  where source_key is not null;

alter table public.notification_outbox enable row level security;
revoke all on public.notification_outbox from anon, authenticated;
-- Service role (cron / server emit) bypasses RLS. Users never read the outbox.

-- Atomic claim for outbox processor (service_role only).
create or replace function public.claim_notification_outbox(p_limit integer, p_as_of timestamptz)
returns setof public.notification_outbox
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with due as (
    select o.id
      from public.notification_outbox o
     where o.delivery in ('pending', 'failed_retryable')
       and coalesce(o.next_attempt_at, o.created_at) <= p_as_of
     order by coalesce(o.next_attempt_at, o.created_at) asc
     limit greatest(1, least(coalesce(p_limit, 50), 200))
     for update skip locked
  ),
  claimed as (
    update public.notification_outbox o
       set attempts = o.attempts + 1,
           updated_at = now()
      from due
     where o.id = due.id
    returning o.*
  )
  select * from claimed;
end;
$$;

revoke all on function public.claim_notification_outbox(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_notification_outbox(integer, timestamptz) to service_role;

-- Clear action-required + cancel pending outbox rows for a resolved source.
create or replace function public.resolve_notification_source(p_source_key text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  cleared integer := 0;
begin
  if p_source_key is null or length(trim(p_source_key)) = 0 then
    return 0;
  end if;

  update public.notifications
     set action_required = false
   where source_key = p_source_key
     and action_required = true;

  get diagnostics cleared = row_count;

  update public.notification_outbox
     set delivery = 'cancelled',
         updated_at = now(),
         last_error = coalesce(last_error, 'source_resolved')
   where source_key = p_source_key
     and delivery in ('pending', 'failed_retryable');

  return cleared;
end;
$$;

revoke all on function public.resolve_notification_source(text) from public, anon, authenticated;
grant execute on function public.resolve_notification_source(text) to service_role;

-- Expand legacy outbox_events delivery honesty (workforce gap alerts).
alter table public.outbox_events
  drop constraint if exists outbox_events_delivery_check;

alter table public.outbox_events
  add constraint outbox_events_delivery_check check (delivery in (
    'in_app_only',
    'blocked_no_provider',
    'pending',
    'provider_accepted',
    'failed_retryable',
    'dead_letter',
    'cancelled'
  ));

-- Audit logs: durable idempotency for retried side-effects (optional).
alter table public.audit_logs
  add column if not exists idempotency_key text;

create unique index if not exists audit_logs_idempotency_uq
  on public.audit_logs (idempotency_key)
  where idempotency_key is not null;

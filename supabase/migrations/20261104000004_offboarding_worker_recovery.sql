-- Offboarding worker recovery: lease TTL, execute progress, access result persistence.

-- ---------------------------------------------------------------------------
-- Offboarding case: durable execute progress + access result + scheduled job link
-- ---------------------------------------------------------------------------
alter table public.offboarding_cases
  add column if not exists access_revocation_result jsonb,
  add column if not exists execution_progress jsonb not null default '{}'::jsonb,
  add column if not exists scheduled_job_id text;

-- ---------------------------------------------------------------------------
-- Scheduled jobs: lease for stuck-running recovery
-- ---------------------------------------------------------------------------
alter table public.scheduled_workforce_jobs
  add column if not exists lease_expires_at timestamptz;

create index if not exists scheduled_workforce_jobs_lease_idx
  on public.scheduled_workforce_jobs (status, lease_expires_at)
  where status = 'running';

-- Drop prior 2-arg claim so we can replace with lease-aware signature.
drop function if exists public.claim_scheduled_workforce_job(text, timestamptz);

-- Atomic pending → running claim with lease. Returns claimed row or no rows.
create or replace function public.claim_scheduled_workforce_job(
  p_id text,
  p_as_of timestamptz,
  p_lease_ms integer default 300000
)
returns public.scheduled_workforce_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed public.scheduled_workforce_jobs;
  lease_ms integer := greatest(coalesce(p_lease_ms, 300000), 1000);
begin
  update public.scheduled_workforce_jobs j
     set status = 'running',
         attempts = j.attempts + 1,
         lease_expires_at = p_as_of + (lease_ms::text || ' milliseconds')::interval,
         updated_at = now()
   where j.id = p_id
     and j.status = 'pending'
     and coalesce(j.next_attempt_at, j.run_after) <= p_as_of
  returning * into claimed;

  return claimed;
end;
$$;

revoke all on function public.claim_scheduled_workforce_job(text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.claim_scheduled_workforce_job(text, timestamptz, integer) to service_role;

-- Recover running jobs whose lease has expired → pending with optional backoff.
create or replace function public.recover_expired_scheduled_workforce_jobs(
  p_kind text,
  p_as_of timestamptz,
  p_backoff_ms integer default 60000
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  recovered integer := 0;
  backoff_ms integer := greatest(coalesce(p_backoff_ms, 60000), 0);
begin
  with expired as (
    update public.scheduled_workforce_jobs j
       set status = 'pending',
           lease_expires_at = null,
           next_attempt_at = case
             when backoff_ms > 0 then p_as_of + (backoff_ms::text || ' milliseconds')::interval
             else null
           end,
           last_error = coalesce(nullif(j.last_error, ''), 'Recovered after lease expiry'),
           updated_at = now()
     where j.kind = p_kind
       and j.status = 'running'
       and j.lease_expires_at is not null
       and j.lease_expires_at < p_as_of
    returning 1
  )
  select count(*)::integer into recovered from expired;

  return recovered;
end;
$$;

revoke all on function public.recover_expired_scheduled_workforce_jobs(text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.recover_expired_scheduled_workforce_jobs(text, timestamptz, integer) to service_role;

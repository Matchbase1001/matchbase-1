-- Scheduled workforce job ops: retry backoff + atomic claim for the offboarding runner.

alter table public.scheduled_workforce_jobs
  add column if not exists next_attempt_at timestamptz;

create index if not exists scheduled_workforce_jobs_retry_idx
  on public.scheduled_workforce_jobs (status, (coalesce(next_attempt_at, run_after)))
  where status = 'pending';

-- Atomic pending → running claim. Returns the claimed row or no rows if lost race / not due.
create or replace function public.claim_scheduled_workforce_job(p_id text, p_as_of timestamptz)
returns public.scheduled_workforce_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed public.scheduled_workforce_jobs;
begin
  update public.scheduled_workforce_jobs j
     set status = 'running',
         attempts = j.attempts + 1,
         updated_at = now()
   where j.id = p_id
     and j.status = 'pending'
     and coalesce(j.next_attempt_at, j.run_after) <= p_as_of
  returning * into claimed;

  return claimed;
end;
$$;

revoke all on function public.claim_scheduled_workforce_job(text, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_scheduled_workforce_job(text, timestamptz) to service_role;

-- Align shift_swap_requests with ShiftSwapRequest domain; close extra_hours RLS gaps;
-- atomic approve RPCs for swap + extra-hours decisions. Safe after 20261104000007.
-- Do not invent live credentials — apply via normal migration pipeline.

-- ---------------------------------------------------------------------------
-- shift_swap_requests → domain columns
-- ---------------------------------------------------------------------------
alter table public.shift_swap_requests
  add column if not exists assignment_id text references public.shift_assignments (id) on delete cascade,
  add column if not exists shift_id text references public.shift_demands (id) on delete cascade,
  add column if not exists from_employee_id text references public.employees (id) on delete cascade,
  add column if not exists note text,
  add column if not exists from_assignment_version integer not null default 1,
  add column if not exists responded_at timestamptz,
  add column if not exists decided_by uuid references public.profiles (id) on delete set null,
  add column if not exists decided_at timestamptz,
  add column if not exists resulting_assignment_id text references public.shift_assignments (id) on delete set null;

-- Backfill from legacy 20261103000002 shape when present.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'shift_swap_requests' and column_name = 'from_assignment_id'
  ) then
    update public.shift_swap_requests s
      set assignment_id = coalesce(s.assignment_id, s.from_assignment_id)
      where s.assignment_id is null and s.from_assignment_id is not null;

    update public.shift_swap_requests s
      set shift_id = a.shift_id,
          from_employee_id = a.employee_id,
          from_assignment_version = coalesce(s.from_assignment_version, a.version, 1)
      from public.shift_assignments a
      where s.assignment_id = a.id
        and (s.shift_id is null or s.from_employee_id is null);
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'shift_swap_requests' and column_name = 'reason'
  ) then
    update public.shift_swap_requests
      set note = coalesce(nullif(note, ''), nullif(reason, ''))
      where note is null and reason is not null and reason <> '';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'shift_swap_requests' and column_name = 'approved_by'
  ) then
    update public.shift_swap_requests
      set decided_by = coalesce(decided_by, approved_by)
      where decided_by is null and approved_by is not null;
  end if;
end $$;

-- Drop legacy status check BEFORE remapping values (pending→requested would
-- otherwise violate shift_swap_requests_status_check from 20261103000002).
alter table public.shift_swap_requests drop constraint if exists shift_swap_requests_status_check;

-- Normalize legacy statuses → domain ShiftSwapStatus.
update public.shift_swap_requests set status = 'requested' where status = 'pending';
update public.shift_swap_requests set status = 'withdrawn' where status = 'cancelled';

alter table public.shift_swap_requests
  alter column status set default 'requested';
alter table public.shift_swap_requests
  add constraint shift_swap_requests_status_check
  check (status in ('requested','accepted','declined','approved','rejected','withdrawn','expired'));

-- Require domain FKs after backfill (rows without assignment are invalid).
alter table public.shift_swap_requests
  alter column assignment_id set not null,
  alter column shift_id set not null,
  alter column from_employee_id set not null;

-- Drop legacy columns once domain ones are populated.
alter table public.shift_swap_requests
  drop column if exists from_assignment_id,
  drop column if exists reason,
  drop column if exists approved_by;

create index if not exists shift_swap_requests_assignment_open_idx
  on public.shift_swap_requests (org_id, assignment_id)
  where status in ('requested', 'accepted');

create index if not exists shift_swap_requests_employee_idx
  on public.shift_swap_requests (org_id, from_employee_id, status);

comment on column public.shift_swap_requests.assignment_id is
  'Maps to ShiftSwapRequest.assignmentId (from-assignment being covered).';
comment on column public.shift_swap_requests.from_assignment_version is
  'Assignment.version at request time — approve refuses on mismatch.';

-- ---------------------------------------------------------------------------
-- RLS: swaps — org read; employee self (from/to); insert by owner or roster:edit;
-- manager update requires roster:edit (hiring requests:approve alone cannot decide).
-- ---------------------------------------------------------------------------
drop policy if exists shift_swap_requests_org_read on public.shift_swap_requests;
drop policy if exists shift_swap_requests_insert on public.shift_swap_requests;
drop policy if exists shift_swap_requests_update on public.shift_swap_requests;
drop policy if exists shift_swap_requests_self_read on public.shift_swap_requests;
drop policy if exists shift_swap_requests_self_insert on public.shift_swap_requests;
drop policy if exists shift_swap_requests_self_update on public.shift_swap_requests;

create policy shift_swap_requests_org_read on public.shift_swap_requests for select to authenticated
  using (exists (
    select 1 from public.org_members m
    where m.org_id = shift_swap_requests.org_id and m.user_id = (select auth.uid())
  ));

create policy shift_swap_requests_self_read on public.shift_swap_requests for select to authenticated
  using (exists (
    select 1 from public.employees e
    where e.user_id = (select auth.uid())
      and e.org_id = shift_swap_requests.org_id
      and (e.id = shift_swap_requests.from_employee_id or e.id = shift_swap_requests.to_employee_id)
  ));

create policy shift_swap_requests_insert on public.shift_swap_requests for insert to authenticated
  with check (
    app.has_permission(org_id, 'roster:edit')
    or exists (
      select 1 from public.employees e
      where e.id = from_employee_id
        and e.user_id = (select auth.uid())
        and e.org_id = org_id
    )
  );

-- Employee may accept/decline/withdraw their own open rows; managers need roster:edit.
create policy shift_swap_requests_self_update on public.shift_swap_requests for update to authenticated
  using (exists (
    select 1 from public.employees e
    where e.user_id = (select auth.uid())
      and e.org_id = shift_swap_requests.org_id
      and (e.id = shift_swap_requests.from_employee_id or e.id = shift_swap_requests.to_employee_id)
  ))
  with check (exists (
    select 1 from public.employees e
    where e.user_id = (select auth.uid())
      and e.org_id = shift_swap_requests.org_id
      and (e.id = shift_swap_requests.from_employee_id or e.id = shift_swap_requests.to_employee_id)
  ));

create policy shift_swap_requests_manager_update on public.shift_swap_requests for update to authenticated
  using (app.has_permission(org_id, 'roster:edit'))
  with check (app.has_permission(org_id, 'roster:edit'));

-- ---------------------------------------------------------------------------
-- extra_hours_requests: write policies + open uniqueness
-- ---------------------------------------------------------------------------
create index if not exists extra_hours_employee_shift_open_idx
  on public.extra_hours_requests (org_id, employee_id, shift_id)
  where status = 'pending';

drop policy if exists extra_hours_insert on public.extra_hours_requests;
drop policy if exists extra_hours_self_update on public.extra_hours_requests;
drop policy if exists extra_hours_manager_update on public.extra_hours_requests;

create policy extra_hours_insert on public.extra_hours_requests for insert to authenticated
  with check (
    app.has_permission(org_id, 'roster:edit')
    or exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.user_id = (select auth.uid())
        and e.org_id = org_id
    )
  );

create policy extra_hours_self_update on public.extra_hours_requests for update to authenticated
  using (exists (
    select 1 from public.employees e
    where e.id = extra_hours_requests.employee_id and e.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.employees e
    where e.id = extra_hours_requests.employee_id and e.user_id = (select auth.uid())
  ));

-- Manager decide requires roster:edit — hiring requests:approve alone cannot approve extra hours.
create policy extra_hours_manager_update on public.extra_hours_requests for update to authenticated
  using (app.has_permission(org_id, 'roster:edit'))
  with check (app.has_permission(org_id, 'roster:edit'));

-- ---------------------------------------------------------------------------
-- Atomic swap approve (transaction + version checks). Returns jsonb:
-- { ok, error?, swap, withdrawn_assignment, new_assignment? }
-- ---------------------------------------------------------------------------
create or replace function public.approve_shift_swap_atomic(
  p_swap_id text,
  p_org_id text,
  p_actor_id uuid,
  p_expected_swap_version integer,
  p_expected_assignment_version integer,
  p_new_assignment jsonb default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_swap public.shift_swap_requests%rowtype;
  v_asn public.shift_assignments%rowtype;
  v_new public.shift_assignments%rowtype;
  v_now timestamptz := now();
begin
  if not app.has_permission(p_org_id, 'roster:edit') then
    return jsonb_build_object('ok', false, 'error', 'Missing roster:edit permission.');
  end if;

  select * into v_swap
  from public.shift_swap_requests
  where id = p_swap_id and org_id = p_org_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Swap request not found.');
  end if;

  -- Idempotent retry: already approved with matching version outcome.
  if v_swap.status = 'approved' then
    select * into v_asn from public.shift_assignments where id = v_swap.assignment_id;
    if v_swap.resulting_assignment_id is not null then
      select * into v_new from public.shift_assignments where id = v_swap.resulting_assignment_id;
    end if;
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'swap', to_jsonb(v_swap),
      'withdrawn_assignment', to_jsonb(v_asn),
      'new_assignment', case when v_new.id is null then null else to_jsonb(v_new) end
    );
  end if;

  if v_swap.version <> p_expected_swap_version then
    return jsonb_build_object('ok', false, 'error', 'Swap changed since you loaded it (version conflict).', 'code', 'conflict');
  end if;

  if v_swap.status not in ('requested', 'accepted') then
    return jsonb_build_object('ok', false, 'error', 'This swap can no longer be approved.');
  end if;
  if v_swap.to_employee_id is not null and v_swap.status <> 'accepted' then
    return jsonb_build_object('ok', false, 'error', 'The cover person must accept before a manager can approve.');
  end if;

  select * into v_asn
  from public.shift_assignments
  where id = v_swap.assignment_id and org_id = p_org_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Assignment or shift not found.');
  end if;
  if v_asn.version <> p_expected_assignment_version then
    return jsonb_build_object('ok', false, 'error', 'The assignment changed since this request. Refresh and try again.', 'code', 'conflict');
  end if;
  if v_asn.status not in ('proposed', 'accepted', 'confirmed') then
    return jsonb_build_object('ok', false, 'error', 'The original assignment is no longer active.');
  end if;
  if v_asn.employee_id <> v_swap.from_employee_id then
    return jsonb_build_object('ok', false, 'error', 'Assignment does not match this swap request.');
  end if;

  update public.shift_assignments
    set status = 'withdrawn',
        version = version + 1,
        updated_at = v_now
    where id = v_asn.id
    returning * into v_asn;

  if p_new_assignment is not null then
    insert into public.shift_assignments (
      id, org_id, shift_id, employee_id, starts_at, ends_at, status, version, created_at, updated_at
    ) values (
      coalesce(p_new_assignment->>'id', gen_random_uuid()::text),
      p_org_id,
      v_swap.shift_id,
      v_swap.to_employee_id,
      (p_new_assignment->>'starts_at')::timestamptz,
      (p_new_assignment->>'ends_at')::timestamptz,
      coalesce(p_new_assignment->>'status', 'accepted'),
      coalesce((p_new_assignment->>'version')::integer, 1),
      coalesce((p_new_assignment->>'created_at')::timestamptz, v_now),
      coalesce((p_new_assignment->>'updated_at')::timestamptz, v_now)
    )
    returning * into v_new;

    update public.shift_swap_requests
      set status = 'approved',
          decided_by = p_actor_id,
          decided_at = v_now,
          resulting_assignment_id = v_new.id,
          version = version + 1,
          updated_at = v_now
      where id = v_swap.id
      returning * into v_swap;
  else
    update public.shift_swap_requests
      set status = 'approved',
          decided_by = p_actor_id,
          decided_at = v_now,
          version = version + 1,
          updated_at = v_now
      where id = v_swap.id
      returning * into v_swap;
  end if;

  return jsonb_build_object(
    'ok', true,
    'swap', to_jsonb(v_swap),
    'withdrawn_assignment', to_jsonb(v_asn),
    'new_assignment', case when v_new.id is null then null else to_jsonb(v_new) end
  );
end;
$$;

revoke all on function public.approve_shift_swap_atomic(text, text, uuid, integer, integer, jsonb) from public, anon;
grant execute on function public.approve_shift_swap_atomic(text, text, uuid, integer, integer, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Atomic extra-hours decide (status CAS + optional assignment insert)
-- ---------------------------------------------------------------------------
create or replace function public.decide_extra_hours_atomic(
  p_request_id text,
  p_org_id text,
  p_actor_id uuid,
  p_approve boolean,
  p_new_assignment jsonb default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.extra_hours_requests%rowtype;
  v_asn public.shift_assignments%rowtype;
  v_now timestamptz := now();
  v_status text;
begin
  if not app.has_permission(p_org_id, 'roster:edit') then
    return jsonb_build_object('ok', false, 'error', 'Missing roster:edit permission.');
  end if;

  select * into v_req
  from public.extra_hours_requests
  where id = p_request_id and org_id = p_org_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Request not found in this organisation.');
  end if;

  v_status := case when p_approve then 'approved' else 'declined' end;

  -- Idempotent retry of the same decision.
  if v_req.status = v_status then
    return jsonb_build_object('ok', true, 'idempotent', true, 'request', to_jsonb(v_req));
  end if;

  if v_req.status <> 'pending' then
    return jsonb_build_object('ok', false, 'error', 'This request has already been decided.');
  end if;

  if p_approve and p_new_assignment is not null then
    insert into public.shift_assignments (
      id, org_id, shift_id, employee_id, starts_at, ends_at, status, version, created_at, updated_at
    ) values (
      coalesce(p_new_assignment->>'id', gen_random_uuid()::text),
      p_org_id,
      v_req.shift_id,
      v_req.employee_id,
      (p_new_assignment->>'starts_at')::timestamptz,
      (p_new_assignment->>'ends_at')::timestamptz,
      coalesce(p_new_assignment->>'status', 'accepted'),
      coalesce((p_new_assignment->>'version')::integer, 1),
      coalesce((p_new_assignment->>'created_at')::timestamptz, v_now),
      coalesce((p_new_assignment->>'updated_at')::timestamptz, v_now)
    )
    returning * into v_asn;
  end if;

  update public.extra_hours_requests
    set status = v_status,
        decided_by = p_actor_id,
        updated_at = v_now
    where id = v_req.id and status = 'pending'
    returning * into v_req;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'This request has already been decided.', 'code', 'conflict');
  end if;

  return jsonb_build_object(
    'ok', true,
    'request', to_jsonb(v_req),
    'new_assignment', case when v_asn.id is null then null else to_jsonb(v_asn) end
  );
end;
$$;

revoke all on function public.decide_extra_hours_atomic(text, text, uuid, boolean, jsonb) from public, anon;
grant execute on function public.decide_extra_hours_atomic(text, text, uuid, boolean, jsonb) to authenticated;

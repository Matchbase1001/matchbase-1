-- Durable hiring + workplace messaging: rich message columns, idempotency,
-- team message rows, revision concurrency, and RLS that re-checks active
-- employment / org membership so revocation stops mid-session access.
--
-- Live apply requires authorised access to the target Supabase project.

-- ---------------------------------------------------------------------------
-- Hiring conversations: starred / read cursors / revision
-- ---------------------------------------------------------------------------
alter table public.conversations
  add column if not exists candidate_starred boolean not null default false,
  add column if not exists employer_starred boolean not null default false,
  add column if not exists candidate_last_read_at timestamptz,
  add column if not exists employer_last_read_at timestamptz,
  add column if not exists revision integer not null default 1;

comment on column public.conversations.revision is
  'Optimistic concurrency for meta updates (star / last-read).';

-- ---------------------------------------------------------------------------
-- Hiring messages: domain ChatMessage fields + durable client idempotency
-- ---------------------------------------------------------------------------
alter table public.conversation_messages
  add column if not exists client_id text,
  add column if not exists edited_at timestamptz,
  add column if not exists unsent_at timestamptz,
  add column if not exists pinned boolean not null default false,
  add column if not exists forwarded boolean not null default false,
  add column if not exists reply_to_id text,
  add column if not exists reactions jsonb not null default '[]'::jsonb,
  add column if not exists attachments jsonb not null default '[]'::jsonb,
  add column if not exists revision integer not null default 1;

-- Relax body check: unsent clears body; attachment-only sends are allowed.
do $$
declare
  r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'conversation_messages'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%body%'
  loop
    execute format('alter table public.conversation_messages drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.conversation_messages
  add constraint conversation_messages_body_check check (
    (
      unsent_at is not null
      and body = ''
    )
    or (
      char_length(btrim(body)) between 1 and 2000
    )
    or (
      char_length(btrim(body)) = 0
      and jsonb_typeof(attachments) = 'array'
      and jsonb_array_length(attachments) > 0
    )
  );

create unique index if not exists conversation_messages_client_idempotency_idx
  on public.conversation_messages (conversation_id, sender_user_id, client_id)
  where client_id is not null and length(btrim(client_id)) > 0;

grant update (
  body, edited_at, unsent_at, pinned, reactions, attachments, revision, client_id, forwarded, reply_to_id
) on public.conversation_messages to authenticated;

drop policy if exists conversation_messages_update on public.conversation_messages;
create policy conversation_messages_update on public.conversation_messages for update to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (
          c.candidate_id = app.current_candidate_id()
          or exists (
            select 1 from public.applications a
            where a.org_id = c.org_id
              and a.candidate_id = c.candidate_id
              and app.can_job_permission(a.job_id, 'applications:view')
          )
        )
    )
  )
  with check (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (
          c.candidate_id = app.current_candidate_id()
          or exists (
            select 1 from public.applications a
            where a.org_id = c.org_id
              and a.candidate_id = c.candidate_id
              and app.can_job_permission(a.job_id, 'applications:view')
          )
        )
    )
  );

-- ---------------------------------------------------------------------------
-- Team conversations: revision; messages move to child table
-- ---------------------------------------------------------------------------
alter table public.team_conversations
  add column if not exists revision integer not null default 1;

comment on column public.team_conversations.messages is
  'Legacy jsonb blob. New writes go to team_conversation_messages; kept for back-compat reads during cutover.';

create table if not exists public.team_conversation_messages (
  id text primary key,
  conversation_id text not null references public.team_conversations (id) on delete cascade,
  sender_user_id uuid not null references public.profiles (id),
  body text not null default '',
  client_id text,
  edited_at timestamptz,
  unsent_at timestamptz,
  pinned boolean not null default false,
  forwarded boolean not null default false,
  reply_to_id text,
  reactions jsonb not null default '[]'::jsonb,
  attachments jsonb not null default '[]'::jsonb,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  constraint team_conversation_messages_body_check check (
    (
      unsent_at is not null
      and body = ''
    )
    or (
      char_length(btrim(body)) between 1 and 2000
    )
    or (
      char_length(btrim(body)) = 0
      and jsonb_typeof(attachments) = 'array'
      and jsonb_array_length(attachments) > 0
    )
  )
);

create index if not exists team_conversation_messages_thread_idx
  on public.team_conversation_messages (conversation_id, created_at);

create unique index if not exists team_conversation_messages_client_idempotency_idx
  on public.team_conversation_messages (conversation_id, sender_user_id, client_id)
  where client_id is not null and length(btrim(client_id)) > 0;

-- Backfill child rows from legacy jsonb messages (best-effort; skip malformed).
insert into public.team_conversation_messages (
  id, conversation_id, sender_user_id, body, client_id, edited_at, unsent_at,
  pinned, forwarded, reply_to_id, reactions, attachments, created_at
)
select
  coalesce(nullif(m->>'id', ''), 'migrated_' || c.id || '_' || ord.ordinality::text),
  c.id,
  (m->>'senderUserId')::uuid,
  coalesce(m->>'body', ''),
  nullif(m->>'clientId', ''),
  nullif(m->>'editedAt', '')::timestamptz,
  nullif(m->>'unsentAt', '')::timestamptz,
  coalesce((m->>'pinned')::boolean, false),
  coalesce((m->>'forwarded')::boolean, false),
  nullif(m->>'replyToId', ''),
  coalesce(m->'reactions', '[]'::jsonb),
  coalesce(m->'attachments', '[]'::jsonb),
  coalesce(nullif(m->>'at', '')::timestamptz, c.created_at)
from public.team_conversations c
cross join lateral jsonb_array_elements(coalesce(c.messages, '[]'::jsonb)) with ordinality as ord(m, ordinality)
where (m->>'senderUserId') ~* '^[0-9a-f-]{36}$'
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Team chat access helpers (active membership OR active employment)
-- ---------------------------------------------------------------------------
create or replace function app.is_org_member(p_org text) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org and m.user_id = (select auth.uid())
  );
$$;

create or replace function app.has_active_employment(p_org text) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.employees e
    where e.org_id = p_org
      and e.user_id = (select auth.uid())
      and e.status = 'active'
  );
$$;

create or replace function app.can_use_team_chat(p_org text) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select app.is_org_member(p_org) or app.has_active_employment(p_org);
$$;

create or replace function app.assigned_to_workplace(p_org text, p_workplace text) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    app.is_org_member(p_org)
    or exists (
      select 1 from public.employees e
      where e.org_id = p_org
        and e.user_id = (select auth.uid())
        and e.status = 'active'
        and p_workplace = any (e.workplace_ids)
    );
$$;

create or replace function app.can_access_team_conversation(p_id text) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.team_conversations c
    where c.id = p_id
      and c.member_user_ids @> to_jsonb((select auth.uid())::text)
      and app.can_use_team_chat(c.org_id)
      and (
        c.kind = 'direct'
        or (
          c.kind = 'workplace'
          and c.workplace_id is not null
          and app.assigned_to_workplace(c.org_id, c.workplace_id)
        )
      )
  );
$$;

revoke all on public.team_conversation_messages from anon, authenticated;
grant select, insert, update on public.team_conversation_messages to authenticated;

alter table public.team_conversation_messages enable row level security;

drop policy if exists team_conversations_member_read on public.team_conversations;
drop policy if exists team_conversations_insert on public.team_conversations;
drop policy if exists team_conversations_update on public.team_conversations;

create policy team_conversations_member_read on public.team_conversations for select to authenticated
  using (app.can_access_team_conversation(id));

create policy team_conversations_insert on public.team_conversations for insert to authenticated
  with check (
    app.can_use_team_chat(org_id)
    and member_user_ids @> to_jsonb((select auth.uid())::text)
  );

create policy team_conversations_update on public.team_conversations for update to authenticated
  using (app.can_access_team_conversation(id))
  with check (app.can_access_team_conversation(id));

drop policy if exists team_conversation_messages_read on public.team_conversation_messages;
drop policy if exists team_conversation_messages_insert on public.team_conversation_messages;
drop policy if exists team_conversation_messages_update on public.team_conversation_messages;

create policy team_conversation_messages_read on public.team_conversation_messages for select to authenticated
  using (app.can_access_team_conversation(conversation_id));

create policy team_conversation_messages_insert on public.team_conversation_messages for insert to authenticated
  with check (
    sender_user_id = (select auth.uid())
    and app.can_access_team_conversation(conversation_id)
  );

create policy team_conversation_messages_update on public.team_conversation_messages for update to authenticated
  using (app.can_access_team_conversation(conversation_id))
  with check (app.can_access_team_conversation(conversation_id));

-- Active employees (not only org_members) need workplace labels for team rooms.
drop policy if exists org_workplaces_employee_read on public.org_workplaces;
create policy org_workplaces_employee_read on public.org_workplaces for select to authenticated
  using (
    exists (
      select 1 from public.employees e
      where e.org_id = org_workplaces.org_id
        and e.user_id = (select auth.uid())
        and e.status = 'active'
    )
  );

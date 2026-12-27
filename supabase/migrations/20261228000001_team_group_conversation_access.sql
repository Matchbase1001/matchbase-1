-- Group chats are team conversations too. Members who can use team chat
-- must be able to read and update the rooms they belong to.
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
        c.kind in ('direct', 'group')
        or (
          c.kind = 'workplace'
          and c.workplace_id is not null
          and app.assigned_to_workplace(c.org_id, c.workplace_id)
        )
      )
  );
$$;

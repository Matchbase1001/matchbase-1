-- Group chats are a third team conversation kind. Demo does not use this constraint.
alter table public.team_conversations drop constraint if exists team_conversations_kind_check;
alter table public.team_conversations
  add constraint team_conversations_kind_check check (kind in ('direct', 'workplace', 'group'));

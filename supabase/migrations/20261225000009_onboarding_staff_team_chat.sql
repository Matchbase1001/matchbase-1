-- New starters (status 'onboarding') are on the team: let them use team chat for
-- their workplace, the same as active staff (they need briefings before their first shift).
create or replace function app.has_active_employment(p_org text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.employees e
    where e.org_id = p_org
      and e.user_id = (select auth.uid())
      and e.status in ('active', 'onboarding')
  );
$$;

create or replace function app.assigned_to_workplace(p_org text, p_workplace text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select
    app.is_org_member(p_org)
    or exists (
      select 1 from public.employees e
      where e.org_id = p_org
        and e.user_id = (select auth.uid())
        and e.status in ('active', 'onboarding')
        and p_workplace = any (e.workplace_ids)
    );
$$;

-- Onboarding people stay in Onboarding until Make active. Team chat and
-- workplace assignment checks apply to active employment only.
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
      and e.status = 'active'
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
        and e.status = 'active'
        and p_workplace = any (e.workplace_ids)
    );
$$;

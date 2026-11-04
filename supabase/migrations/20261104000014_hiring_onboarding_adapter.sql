-- Hiring / onboarding adapter alignment (credential-independent engineering).
-- Does not touch messaging, vault, or access-review migrations.

-- application_source: domain includes auto_apply_policy
do $$
begin
  if not exists (
    select 1 from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'application_source' and e.enumlabel = 'auto_apply_policy'
  ) then
    alter type public.application_source add value 'auto_apply_policy';
  end if;
end $$;

-- Jobs: domain uses employmentTypes[] + optional workplace_ids for offer handoff
alter table public.jobs
  add column if not exists employment_types public.employment_type[] not null default '{}';

alter table public.jobs
  add column if not exists workplace_ids text[] not null default '{}';

update public.jobs
set employment_types = array[employment_type]
where cardinality(employment_types) = 0;

-- Profile bootstrap: create profiles row when auth.users is created (signup / OAuth).
-- Idempotent; service-role signup also inserts profiles explicitly.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, is_demo)
  values (
    new.id,
    coalesce(new.email, new.id::text || '@users.invalid'),
    coalesce(new.raw_user_meta_data->>'name', split_part(coalesce(new.email, 'User'), '@', 1), 'User'),
    coalesce((new.raw_user_meta_data->>'is_demo')::boolean, false)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

comment on function public.handle_new_auth_user() is
  'Bootstrap profiles for new auth.users. Signup actions still create org/candidate rows; this only covers identity.';

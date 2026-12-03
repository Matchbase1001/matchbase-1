-- Matchbase Admin Portal role. Separate from platform_admin (the operations console)
-- and from org role "admin". The role can only be written by the service role
-- or a database superuser, never by the signed-in user.

alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'profiles'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%platform_role%'
  loop
    execute format('alter table public.profiles drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.profiles
  add constraint profiles_platform_role_check
  check (platform_role in ('platform_admin', 'portal_admin'));

create or replace function public.protect_profile_portal_privileges()
returns trigger
language plpgsql
as $$
begin
  if auth.role() is null or auth.role() = 'service_role' then
    return new;
  end if;
  if new.platform_role is distinct from old.platform_role
     or new.must_change_password is distinct from old.must_change_password then
    raise exception 'These profile fields cannot be changed by this account';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_portal_privileges on public.profiles;
create trigger protect_profile_portal_privileges
  before update on public.profiles
  for each row execute function public.protect_profile_portal_privileges();

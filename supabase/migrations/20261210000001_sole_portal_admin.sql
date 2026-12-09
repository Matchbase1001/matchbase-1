-- The admin portal belongs to one address. No other profile can hold portal_admin,
-- and only one profile can hold it.

update public.profiles
set platform_role = null
where platform_role = 'portal_admin'
  and lower(email::text) <> 'admin@matchbase.com.au';

alter table public.profiles
  drop constraint if exists profiles_sole_portal_admin_email;

alter table public.profiles
  add constraint profiles_sole_portal_admin_email
  check (
    platform_role is distinct from 'portal_admin'
    or lower(email::text) = 'admin@matchbase.com.au'
  );

create unique index if not exists profiles_one_portal_admin
  on public.profiles ((platform_role))
  where platform_role = 'portal_admin';

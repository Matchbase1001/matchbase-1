-- Tables created through the hosted migration role do not receive Supabase's
-- usual service_role grants. The server uses that role after Google sign-in.
-- Row level security still applies to anon and authenticated.
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant all privileges on all routines in schema public to service_role;

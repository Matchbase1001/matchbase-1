-- Weekly hours on a job are optional in the app ("include hours" on the job form),
-- but the column required a value, so posting a job without hours failed.
alter table public.jobs alter column weekly_hours drop not null;

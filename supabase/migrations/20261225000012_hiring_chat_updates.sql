-- The conversations_touch policy lets the employer and the applicant update their own
-- hiring threads (last activity, read and star state), but the update permission was
-- never granted, so marking read, starring and follow-up questions failed.
grant update (updated_at, candidate_last_read_at, employer_last_read_at, candidate_starred, employer_starred, revision) on public.conversations to authenticated;

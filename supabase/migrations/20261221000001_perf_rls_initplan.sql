-- Review only. Do not apply until you have checked this file.
-- Rewrites candidate premium read policies so auth.uid() is evaluated once per
-- statement, matching the rest of the schema. Access stays "own rows only".

drop policy if exists candidate_subscriptions_read on public.candidate_subscriptions;
create policy candidate_subscriptions_read on public.candidate_subscriptions
  for select using (user_id = (select auth.uid())::text);

drop policy if exists candidate_invoices_read on public.candidate_invoices;
create policy candidate_invoices_read on public.candidate_invoices
  for select using (user_id = (select auth.uid())::text);

drop policy if exists premium_resumes_read on public.premium_resume_documents;
create policy premium_resumes_read on public.premium_resume_documents
  for select using (user_id = (select auth.uid())::text);

drop policy if exists premium_letters_read on public.premium_cover_letters;
create policy premium_letters_read on public.premium_cover_letters
  for select using (user_id = (select auth.uid())::text);

drop policy if exists premium_interviews_read on public.premium_interview_sessions;
create policy premium_interviews_read on public.premium_interview_sessions
  for select using (user_id = (select auth.uid())::text);

drop policy if exists premium_goals_read on public.premium_career_goals;
create policy premium_goals_read on public.premium_career_goals
  for select using (user_id = (select auth.uid())::text);

drop policy if exists premium_searches_read on public.premium_saved_searches;
create policy premium_searches_read on public.premium_saved_searches
  for select using (user_id = (select auth.uid())::text);

drop policy if exists premium_alerts_read on public.premium_job_alert_profiles;
create policy premium_alerts_read on public.premium_job_alert_profiles
  for select using (user_id = (select auth.uid())::text);

drop policy if exists premium_signals_read on public.premium_job_signals;
create policy premium_signals_read on public.premium_job_signals
  for select using (
    exists (
      select 1 from public.candidates c
      where c.id = premium_job_signals.candidate_id and c.user_id = (select auth.uid())
    )
  );

drop policy if exists premium_usage_read on public.premium_ai_usage;
create policy premium_usage_read on public.premium_ai_usage
  for select using (user_id = (select auth.uid())::text);

drop policy if exists premium_notes_read on public.premium_match_notes;
create policy premium_notes_read on public.premium_match_notes
  for select using (user_id = (select auth.uid())::text);

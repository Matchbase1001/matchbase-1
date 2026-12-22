-- Additive. Stores the identity-check result on the candidate row.
-- Candidates can read their own result through the existing table SELECT grant.
-- They cannot update this column: authenticated UPDATE grants stay on profile
-- fields only. Only the server writes identity_verification after a provider
-- pass, fail, or draft save.
-- Review this file before running it. Do not treat a missing column as a pass.

alter table public.candidates
  add column if not exists identity_verification jsonb;

comment on column public.candidates.identity_verification is
  'Candidate identity check. verified is written only after a live provider pass. Document images stay with the provider.';

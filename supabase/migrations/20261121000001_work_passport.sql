-- Work Passport presentation. Experience verification and role skills stay inside experience jsonb.
-- Additive. Existing rows keep a null cover and an empty skill-offer list.

alter table public.candidates
  add column if not exists cover jsonb,
  add column if not exists skill_offers jsonb not null default '[]';

grant update (cover, skill_offers) on public.candidates to authenticated;

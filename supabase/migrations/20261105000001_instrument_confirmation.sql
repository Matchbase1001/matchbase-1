-- Employer-confirmed award coverage and classification history.
-- Demo runtime stores the same fields on the employee JSON document.
-- This does not connect the Fair Work Commission pay database.

alter table public.employees
  add column if not exists instrument_confirmation jsonb,
  add column if not exists contract_policy jsonb,
  add column if not exists classification_changes jsonb not null default '[]'::jsonb;

-- Planned breaks belong to the assignment, not only the shared shift.
-- They are a plan, not evidence that the break was taken.

alter table public.shift_assignments
  add column if not exists planned_breaks jsonb not null default '[]'::jsonb,
  add column if not exists break_plan_note text;

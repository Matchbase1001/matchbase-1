-- The app can hold more than one assignment row for the same person on a shift
-- (a re-offer after a decline, or split cover across two stretches). The original
-- one-row rule made those saves fail. Keep an index for lookups instead.
alter table public.shift_assignments drop constraint if exists shift_assignments_shift_id_employee_id_key;
create index if not exists shift_assignments_shift_employee_idx on public.shift_assignments (shift_id, employee_id);

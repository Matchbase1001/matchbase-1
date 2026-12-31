-- Profile saves write languages with the other newer candidate columns.
-- The languages column was added without an update grant, so every signed-in
-- profile save failed with permission denied for table candidates.
grant update (languages) on public.candidates to authenticated;

-- Languages a candidate speaks and how well: [{ "name": "Korean", "level": "fluent" }].
alter table public.candidates add column if not exists languages jsonb not null default '[]'::jsonb;

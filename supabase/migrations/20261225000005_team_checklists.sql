-- Daily checklists per workspace, with ticks. Server only.
create table if not exists public.team_checklists (
  id text primary key,
  org_id text not null,
  workplace_id text not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists team_checklists_place_idx on public.team_checklists (org_id, workplace_id);
alter table public.team_checklists enable row level security;

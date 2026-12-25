-- Square sales by hour, for rostering to demand and wages as a share of sales.
-- Read and written only by the server (service role) after its own permission checks.
-- Tokens live encrypted in payroll_integration_secrets (provider 'square').

create table if not exists public.sales_connections (
  org_id text primary key references public.organisations (id) on delete cascade,
  provider text not null default 'square' check (provider in ('square')),
  merchant_id text,
  merchant_name text,
  locations jsonb not null default '[]'::jsonb,
  location_map jsonb not null default '{}'::jsonb,
  target jsonb not null default '{}'::jsonb,
  connected_at timestamptz,
  connected_by text,
  last_synced_at timestamptz,
  last_sync_error text,
  updated_at timestamptz not null default now()
);

create table if not exists public.sales_hourly (
  org_id text not null references public.organisations (id) on delete cascade,
  location_id text not null,
  date date not null,
  hour smallint not null check (hour between 0 and 23),
  cents bigint not null default 0,
  txn_count integer not null default 0,
  primary key (org_id, location_id, date, hour)
);

create index if not exists sales_hourly_org_date on public.sales_hourly (org_id, date);

alter table public.sales_connections enable row level security;
alter table public.sales_hourly enable row level security;

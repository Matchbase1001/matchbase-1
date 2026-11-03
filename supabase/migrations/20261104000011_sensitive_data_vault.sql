-- Sensitive-data vault: encrypted TFN / bank / super storage boundary.
-- Additive only — do NOT apply live from this engineering pass without ops review.
-- Ciphertext is never readable via broad payroll:view RLS; service role / restricted
-- server APIs perform decrypt after permission + purpose + audit checks.

-- Encrypted vault items (envelope AES-256-GCM). No plaintext columns.
create table if not exists public.sensitive_vault_items (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  kind text not null check (kind in ('tfn', 'bank_account', 'super_member')),
  status text not null default 'present'
    check (status in ('missing', 'present', 'pending_verification', 'scheduled_purge')),
  masked text not null default '',
  key_version text not null,
  version integer not null default 1,
  -- Envelope fields (base64). Application layer owns encrypt/decrypt.
  alg text not null default 'aes-256-gcm' check (alg = 'aes-256-gcm'),
  wrapped_dek text not null,
  iv text not null,
  ciphertext text not null,
  aad text not null,
  pending_change_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, employee_id, kind)
);
create index if not exists sensitive_vault_items_org_employee_idx
  on public.sensitive_vault_items (org_id, employee_id);

-- Audit trail — detail must never contain secret values (enforced in app).
create table if not exists public.sensitive_vault_audit (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null,
  kind text not null,
  action text not null,
  purpose text not null,
  actor_id text not null,
  detail text not null default '',
  at timestamptz not null default now()
);
create index if not exists sensitive_vault_audit_org_at_idx
  on public.sensitive_vault_audit (org_id, at desc);

-- Dual-control change requests for replacements of existing secrets.
create table if not exists public.sensitive_vault_change_requests (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  kind text not null check (kind in ('tfn', 'bank_account', 'super_member')),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'expired')),
  requested_by text not null,
  proposed_masked text not null default '',
  purpose text not null,
  alg text not null default 'aes-256-gcm',
  wrapped_dek text not null,
  iv text not null,
  ciphertext text not null,
  aad text not null,
  key_version text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text,
  resolution_note text
);
create index if not exists sensitive_vault_change_requests_org_status_idx
  on public.sensitive_vault_change_requests (org_id, status);

-- Private evidence metadata (encrypted bytes referenced by storage_key).
create table if not exists public.sensitive_vault_evidence (
  id text primary key default gen_random_uuid()::text,
  org_id text not null references public.organisations (id) on delete cascade,
  employee_id text not null references public.employees (id) on delete cascade,
  doc_type text not null,
  storage_key text not null,
  mime_type text not null default 'application/octet-stream',
  file_name text not null default '',
  size_bytes bigint not null default 0,
  alg text,
  wrapped_dek text,
  iv text,
  ciphertext text,
  aad text,
  key_version text,
  created_at timestamptz not null default now(),
  created_by text not null
);
create index if not exists sensitive_vault_evidence_org_employee_idx
  on public.sensitive_vault_evidence (org_id, employee_id);

alter table public.sensitive_vault_items enable row level security;
alter table public.sensitive_vault_audit enable row level security;
alter table public.sensitive_vault_change_requests enable row level security;
alter table public.sensitive_vault_evidence enable row level security;

revoke all on public.sensitive_vault_items from anon, authenticated;
revoke all on public.sensitive_vault_audit from anon, authenticated;
revoke all on public.sensitive_vault_change_requests from anon, authenticated;
revoke all on public.sensitive_vault_evidence from anon, authenticated;

-- Authenticated clients may see masked metadata only (no ciphertext columns exposed
-- via a broad select). Ciphertext access is service-role / server API only.
grant select (id, org_id, employee_id, kind, status, masked, key_version, version, pending_change_id, created_at, updated_at)
  on public.sensitive_vault_items to authenticated;
grant select on public.sensitive_vault_audit to authenticated;

create policy sensitive_vault_items_mask_read on public.sensitive_vault_items
  for select to authenticated
  using (
    app.has_permission(org_id, 'payroll:view')
    or app.has_permission(org_id, 'payroll:manage_data')
    or app.has_permission(org_id, 'employees:view')
  );

create policy sensitive_vault_audit_read on public.sensitive_vault_audit
  for select to authenticated
  using (
    app.has_permission(org_id, 'settings:manage')
    or app.has_permission(org_id, 'payroll:manage_data')
  );

-- No insert/update/delete policies for authenticated — writes go through service role
-- after server-side permission + purpose + audit checks.

comment on table public.sensitive_vault_items is
  'Encrypted TFN/bank/super vault. Live capture disabled until KMS + independent review. See docs/SENSITIVE_DATA_VAULT.md.';
comment on table public.sensitive_vault_audit is
  'Vault access audit. detail must never contain secret values.';

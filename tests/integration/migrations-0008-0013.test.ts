/**
 * Isolated PGlite exercise of the full supabase/migrations sequence, plus
 * upgrade paths: through 0007 → seed → 0008–0013, and through 0011 → 0012–0013.
 * Does not touch a live project.
 *
 * DB: @electric-sql/pglite with citext + auth/storage stubs (storage.buckets so
 * 0012's bucket insert is exercisable; live Supabase Storage API remains B).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { beforeAll, describe, expect, it } from "vitest";

const OWNER = "00000000-0000-0000-0000-000000000101";
const EMP_FROM = "00000000-0000-0000-0000-000000000102";
const EMP_TO = "00000000-0000-0000-0000-000000000103";

const MIGRATIONS_DIR = path.join(process.cwd(), "supabase", "migrations");
const M0007 = "20261104000007_permission_set_reconciliation_and_payroll_presets.sql";
const M0008 = "20261104000008_shift_swaps_extra_hours_domain.sql";
const M0009 = "20261104000009_messaging_persistence.sql";
const M0010 = "20261104000010_access_review_resolution_columns.sql";
const M0011 = "20261104000011_sensitive_data_vault.sql";
const M0012 = "20261104000012_chat_attachments_storage.sql";
const M0013 = "20261104000013_durable_notifications.sql";
const M0014 = "20261104000014_hiring_onboarding_adapter.sql";

const EXPECTED_LATEST = [M0008, M0009, M0010, M0011, M0012, M0013, M0014];

/** Minimal Supabase stand-ins. storage.buckets is stubbed so 0012's insert is not a hard skip. */
const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant execute on function auth.role() to anon, authenticated, service_role;
  create schema storage;
  create table storage.buckets (
    id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]
  );
  grant usage on schema public to anon, authenticated, service_role;
`;

const ORG_SETTINGS = JSON.stringify({
  defaultCurrency: "AUD",
  timezone: "Australia/Sydney",
  clarificationAutopilot: true,
  clarificationResponseDays: 4,
  clarificationMaxReminders: 2,
  pipelineStages: [],
});

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

async function applyMigrations(db: PGlite, files: string[]): Promise<string[]> {
  const applied: string[] = [];
  for (const file of files) {
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
    applied.push(file);
  }
  return applied;
}

async function createDb(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { citext } });
  await db.exec(SUPABASE_STUBS);
  return db;
}

async function asUser<T = Record<string, unknown>>(db: PGlite, uid: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx: Transaction) => {
    await tx.exec(`set local role authenticated`);
    await tx.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
    const res = await tx.query<T>(sql, params);
    return res.rows;
  });
}

async function asServiceRole<T = Record<string, unknown>>(db: PGlite, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx: Transaction) => {
    await tx.exec(`set local role service_role`);
    const res = await tx.query<T>(sql, params);
    return res.rows;
  });
}

async function seedUpgradeBase(db: PGlite): Promise<void> {
  await db.exec(readFileSync(path.join(process.cwd(), "supabase", "seed.sql"), "utf8"));
  await db.exec(`
    insert into auth.users (id, email) values
      ('${OWNER}', 'owner@mig.test'),
      ('${EMP_FROM}', 'from@mig.test'),
      ('${EMP_TO}', 'to@mig.test');
    insert into public.profiles (id, email, name) values
      ('${OWNER}', 'owner@mig.test', 'Migration Owner'),
      ('${EMP_FROM}', 'from@mig.test', 'From Emp'),
      ('${EMP_TO}', 'to@mig.test', 'To Emp')
    on conflict (id) do update set email = excluded.email, name = excluded.name;
    insert into public.organisations (id, name, slug, settings, abn, verification_status, verification_source)
      values ('org_mig', 'Migration Org', 'org-mig', '${ORG_SETTINGS}', '51824753556', 'business_verified', 'manual');
    insert into public.subscriptions (org_id, plan_id, status, provider, current_period_start, current_period_end)
      values ('org_mig', 'business', 'active', 'mock', now(), now() + interval '30 days');
    insert into public.permission_sets (id, org_id, name, description, level, permissions, assigned_jobs_only, built_in, defaults_version) values
      ('ps_hist_rec', 'org_mig', 'Recruiter', 'historical', 'standard',
        array['jobs:create','jobs:edit','jobs:publish','applications:view','applications:move','applications:move_sensitive',
          'applications:override','notes:write','clarifications:send','interviews:manage','feedback:write','scenarios:run',
          'marketplace:search','marketplace:invite','import:run','export:run','analytics:view','roster:view','roster:edit',
          'requests:submit','offers:issue','contracts:issue','employees:view','timesheets:create']::text[],
        false, 'recruiter', 1),
      ('ps_custom_wm', 'org_mig', 'Custom WM', 'ambiguous customisation', 'enhanced',
        array['roster:view','roster:edit','employees:offboard','timesheets:approve']::text[],
        false, 'workplace_manager', 1),
      ('ps_custom', 'org_mig', 'Custom Set', 'pure custom', 'standard',
        array['jobs:create']::text[], false, null, null);
    insert into public.org_members (org_id, user_id, role, assigned_job_ids)
      values ('org_mig', '${OWNER}', 'owner', '{}');
    insert into public.org_invitations (org_id, email, role, invited_by, status)
      values ('org_mig', 'invitee@mig.test', 'recruiter', '${OWNER}', 'pending');
    insert into public.org_workplaces (id, org_id, label) values ('wp_mig', 'org_mig', 'Main floor');
    insert into public.employees (id, org_id, user_id, full_name, email, workplace_ids, start_date, status) values
      ('emp_from', 'org_mig', '${EMP_FROM}', 'From Emp', 'from@mig.test', '{wp_mig}', '2026-01-01', 'active'),
      ('emp_to', 'org_mig', '${EMP_TO}', 'To Emp', 'to@mig.test', '{wp_mig}', '2026-01-01', 'active');
    insert into public.shift_demands (id, org_id, workplace_id, workplace_label, role_title, starts_at, ends_at, required_headcount, status) values
      ('shift_mig', 'org_mig', 'wp_mig', 'Main floor', 'Barista',
        '2026-11-10T09:00:00Z', '2026-11-10T17:00:00Z', 1, 'published'),
      ('shift_eh', 'org_mig', 'wp_mig', 'Main floor', 'Barista OT',
        '2026-11-10T17:00:00Z', '2026-11-10T19:00:00Z', 1, 'published');
    insert into public.shift_assignments (id, org_id, shift_id, employee_id, starts_at, ends_at, status, version) values
      ('asn_mig', 'org_mig', 'shift_mig', 'emp_from',
        '2026-11-10T09:00:00Z', '2026-11-10T17:00:00Z', 'accepted', 1);
    insert into public.shift_swap_requests (id, org_id, from_assignment_id, to_employee_id, status, reason, version) values
      ('swap_legacy', 'org_mig', 'asn_mig', 'emp_to', 'pending', 'need cover', 1);
  `);
}

describe("migration numbering (0008–0013)", () => {
  it("has unique ordered filenames through chat attachments + durable notifications", () => {
    const files = migrationFiles();
    const latest = files.filter((f) => EXPECTED_LATEST.includes(f));
    expect(latest).toEqual(EXPECTED_LATEST);
    // Supabase versions are the 14-char timestamp prefix — collisions break apply order.
    const numbers = files.map((f) => f.slice(0, 14));
    expect(new Set(numbers).size).toBe(numbers.length);
    for (const required of EXPECTED_LATEST) {
      expect(files.indexOf(required)).toBeGreaterThan(files.indexOf(M0007));
    }
    expect(files.indexOf(M0012)).toBeLessThan(files.indexOf(M0013));
  });
});

describe("fresh DB: apply all migrations", () => {
  let db: PGlite;
  let applied: string[];

  beforeAll(async () => {
    db = await createDb();
    applied = await applyMigrations(db, migrationFiles());
  }, 90_000);

  it("applies every migration file in sort order including 0008–0013", () => {
    expect(applied).toEqual(migrationFiles());
    for (const required of EXPECTED_LATEST) {
      expect(applied).toContain(required);
    }
    expect(applied.indexOf(M0008)).toBeLessThan(applied.indexOf(M0009));
    expect(applied.indexOf(M0009)).toBeLessThan(applied.indexOf(M0010));
    expect(applied.indexOf(M0010)).toBeLessThan(applied.indexOf(M0011));
    expect(applied.indexOf(M0011)).toBeLessThan(applied.indexOf(M0012));
    expect(applied.indexOf(M0012)).toBeLessThan(applied.indexOf(M0013));
    expect(applied.indexOf(M0013)).toBeLessThan(applied.indexOf(M0014));
  });

  it("defines resolved_by as uuid FK to profiles.id", async () => {
    const col = await db.query<{ data_type: string; udt_name: string }>(`
      select data_type, udt_name from information_schema.columns
      where table_schema = 'public' and table_name = 'access_review_items' and column_name = 'resolved_by'
    `);
    expect(col.rows[0]).toEqual({ data_type: "uuid", udt_name: "uuid" });

    const fk = await db.query<{
      foreign_table: string;
      foreign_column: string;
      col_type: string;
      fk_col_type: string;
    }>(`
      select
        ccu.table_name as foreign_table,
        ccu.column_name as foreign_column,
        c.data_type as col_type,
        fc.data_type as fk_col_type
      from information_schema.table_constraints tc
      join information_schema.key_column_usage kcu
        on tc.constraint_name = kcu.constraint_name and tc.table_schema = kcu.table_schema
      join information_schema.constraint_column_usage ccu
        on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
      join information_schema.columns c
        on c.table_schema = 'public' and c.table_name = tc.table_name and c.column_name = kcu.column_name
      join information_schema.columns fc
        on fc.table_schema = 'public' and fc.table_name = ccu.table_name and fc.column_name = ccu.column_name
      where tc.table_schema = 'public'
        and tc.table_name = 'access_review_items'
        and tc.constraint_type = 'FOREIGN KEY'
        and kcu.column_name = 'resolved_by'
    `);
    expect(fk.rows).toEqual([
      {
        foreign_table: "profiles",
        foreign_column: "id",
        col_type: "uuid",
        fk_col_type: "uuid",
      },
    ]);
  });

  it("exposes swap/extra-hours RPCs with uuid actor + expected grants", async () => {
    const rpcs = await db.query<{ proname: string; args: string }>(`
      select p.proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('approve_shift_swap_atomic', 'decide_extra_hours_atomic')
      order by 1
    `);
    expect(rpcs.rows).toEqual([
      {
        proname: "approve_shift_swap_atomic",
        args: "p_swap_id text, p_org_id text, p_actor_id uuid, p_expected_swap_version integer, p_expected_assignment_version integer, p_new_assignment jsonb",
      },
      {
        proname: "decide_extra_hours_atomic",
        args: "p_request_id text, p_org_id text, p_actor_id uuid, p_approve boolean, p_new_assignment jsonb",
      },
    ]);

    const grants = await db.query<{ routine_name: string; grantee: string; privilege_type: string }>(`
      select routine_name, grantee, privilege_type
      from information_schema.routine_privileges
      where specific_schema = 'public'
        and routine_name in ('approve_shift_swap_atomic', 'decide_extra_hours_atomic')
        and grantee in ('authenticated', 'anon', 'PUBLIC')
      order by 1, 2
    `);
    expect(
      grants.rows
        .filter((g) => g.grantee === "authenticated")
        .map((g) => g.routine_name)
        .sort(),
    ).toEqual(["approve_shift_swap_atomic", "decide_extra_hours_atomic"]);
    expect(grants.rows.filter((g) => g.grantee === "anon" || g.grantee === "PUBLIC")).toEqual([]);
  });

  it("creates messaging client_id unique indexes and vault tables without plaintext secret columns", async () => {
    const idxs = await db.query<{ indexname: string }>(`
      select indexname from pg_indexes
      where schemaname = 'public'
        and indexname in (
          'conversation_messages_client_idempotency_idx',
          'team_conversation_messages_client_idempotency_idx',
          'access_review_items_pending_set_uidx',
          'extra_hours_employee_shift_open_idx'
        )
      order by 1
    `);
    expect(idxs.rows.map((r) => r.indexname)).toEqual([
      "access_review_items_pending_set_uidx",
      "conversation_messages_client_idempotency_idx",
      "extra_hours_employee_shift_open_idx",
      "team_conversation_messages_client_idempotency_idx",
    ]);

    const tables = await db.query<{ table_name: string }>(`
      select table_name from information_schema.tables
      where table_schema = 'public' and table_name like 'sensitive_vault%'
      order by 1
    `);
    expect(tables.rows.map((t) => t.table_name)).toEqual(["sensitive_vault_audit", "sensitive_vault_change_requests", "sensitive_vault_evidence", "sensitive_vault_items"]);

    const suspicious = await db.query<{ table_name: string; column_name: string }>(`
      select table_name, column_name from information_schema.columns
      where table_schema = 'public'
        and table_name like 'sensitive_vault%'
        and column_name ~* '(^tfn$|bsb|account_number|account_name|tax_file|plaintext|pan|secret_value)'
    `);
    expect(suspicious.rows).toEqual([]);

    const itemCols = await db.query<{ column_name: string }>(`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'sensitive_vault_items'
      order by ordinal_position
    `);
    expect(itemCols.rows.map((c) => c.column_name)).toEqual(expect.arrayContaining(["masked", "wrapped_dek", "iv", "ciphertext", "aad", "alg", "key_version"]));
    expect(itemCols.rows.map((c) => c.column_name)).not.toEqual(expect.arrayContaining(["tfn", "bsb"]));
  });

  it("enables RLS on vault + access_review + team_conversation_messages", async () => {
    const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(`
      select c.relname, c.relrowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in (
          'access_review_items',
          'team_conversation_messages',
          'sensitive_vault_items',
          'sensitive_vault_audit',
          'sensitive_vault_change_requests',
          'sensitive_vault_evidence'
        )
      order by 1
    `);
    expect(rls.rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  it("0012: chat-attachments bucket + chat_attachment_objects RLS/revokes", async () => {
    const bucket = await db.query<{ id: string; public: boolean; file_size_limit: string }>(`
      select id, public, file_size_limit::text from storage.buckets where id = 'chat-attachments'
    `);
    expect(bucket.rows).toEqual([{ id: "chat-attachments", public: false, file_size_limit: "8388608" }]);

    const cols = await db.query<{ column_name: string; data_type: string }>(`
      select column_name, data_type from information_schema.columns
      where table_schema = 'public' and table_name = 'chat_attachment_objects'
      order by ordinal_position
    `);
    expect(cols.rows.map((c) => c.column_name)).toEqual(["storage_key", "mime_type", "size_bytes", "content_base64", "created_at"]);

    const rls = await db.query<{ relrowsecurity: boolean }>(`
      select c.relrowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'chat_attachment_objects'
    `);
    expect(rls.rows[0]?.relrowsecurity).toBe(true);

    await expect(
      asUser(
        db,
        OWNER,
        `insert into public.chat_attachment_objects (storage_key, mime_type, size_bytes, content_base64)
         values ('k1', 'text/plain', 4, 'dGVzdA==')`,
      ),
    ).rejects.toThrow(/permission denied/);

    // Owner/session (migration runner) can upsert — mirrors service-role server path.
    await db.exec(`
      insert into public.chat_attachment_objects (storage_key, mime_type, size_bytes, content_base64)
        values ('k_ok', 'text/plain', 4, 'dGVzdA==');
    `);
    const row = await db.query<{ storage_key: string }>(`
      select storage_key from public.chat_attachment_objects where storage_key = 'k_ok'
    `);
    expect(row.rows).toEqual([{ storage_key: "k_ok" }]);
  });

  it("0013: notification durable columns, outbox FKs/RLS, service_role RPCs", async () => {
    const notifCols = await db.query<{ column_name: string; data_type: string; udt_name: string }>(`
      select column_name, data_type, udt_name from information_schema.columns
      where table_schema = 'public' and table_name = 'notifications'
        and column_name in ('section', 'action_required', 'source_key', 'idempotency_key', 'org_id')
      order by 1
    `);
    expect(notifCols.rows.map((c) => c.column_name)).toEqual(["action_required", "idempotency_key", "org_id", "section", "source_key"]);
    expect(notifCols.rows.find((c) => c.column_name === "org_id")).toMatchObject({
      data_type: "text",
      udt_name: "text",
    });

    const orgFk = await db.query<{ foreign_table: string; foreign_column: string }>(`
      select ccu.table_name as foreign_table, ccu.column_name as foreign_column
      from information_schema.table_constraints tc
      join information_schema.key_column_usage kcu
        on tc.constraint_name = kcu.constraint_name and tc.table_schema = kcu.table_schema
      join information_schema.constraint_column_usage ccu
        on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
      where tc.table_schema = 'public' and tc.table_name = 'notifications'
        and tc.constraint_type = 'FOREIGN KEY' and kcu.column_name = 'org_id'
    `);
    expect(orgFk.rows).toEqual([{ foreign_table: "organisations", foreign_column: "id" }]);

    const outboxFks = await db.query<{
      column_name: string;
      foreign_table: string;
      foreign_column: string;
      col_type: string;
      fk_col_type: string;
    }>(`
      select
        kcu.column_name,
        ccu.table_name as foreign_table,
        ccu.column_name as foreign_column,
        c.data_type as col_type,
        fc.data_type as fk_col_type
      from information_schema.table_constraints tc
      join information_schema.key_column_usage kcu
        on tc.constraint_name = kcu.constraint_name and tc.table_schema = kcu.table_schema
      join information_schema.constraint_column_usage ccu
        on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
      join information_schema.columns c
        on c.table_schema = 'public' and c.table_name = tc.table_name and c.column_name = kcu.column_name
      join information_schema.columns fc
        on fc.table_schema = 'public' and fc.table_name = ccu.table_name and fc.column_name = ccu.column_name
      where tc.table_schema = 'public' and tc.table_name = 'notification_outbox'
        and tc.constraint_type = 'FOREIGN KEY'
      order by 1
    `);
    expect(outboxFks.rows).toEqual([
      {
        column_name: "notification_id",
        foreign_table: "notifications",
        foreign_column: "id",
        col_type: "text",
        fk_col_type: "text",
      },
      {
        column_name: "org_id",
        foreign_table: "organisations",
        foreign_column: "id",
        col_type: "text",
        fk_col_type: "text",
      },
      {
        column_name: "user_id",
        foreign_table: "profiles",
        foreign_column: "id",
        col_type: "uuid",
        fk_col_type: "uuid",
      },
    ]);

    const rls = await db.query<{ relrowsecurity: boolean }>(`
      select c.relrowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'notification_outbox'
    `);
    expect(rls.rows[0]?.relrowsecurity).toBe(true);

    const rpcs = await db.query<{ proname: string; args: string }>(`
      select p.proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('claim_notification_outbox', 'resolve_notification_source')
      order by 1
    `);
    expect(rpcs.rows).toEqual([
      {
        proname: "claim_notification_outbox",
        args: "p_limit integer, p_as_of timestamp with time zone",
      },
      { proname: "resolve_notification_source", args: "p_source_key text" },
    ]);

    const grants = await db.query<{ routine_name: string; grantee: string }>(`
      select routine_name, grantee
      from information_schema.routine_privileges
      where specific_schema = 'public'
        and routine_name in ('claim_notification_outbox', 'resolve_notification_source')
        and grantee in ('service_role', 'authenticated', 'anon', 'PUBLIC')
      order by 1, 2
    `);
    expect(grants.rows).toEqual([
      { routine_name: "claim_notification_outbox", grantee: "service_role" },
      { routine_name: "resolve_notification_source", grantee: "service_role" },
    ]);

    const colGrants = await db.query<{ column_name: string; privilege_type: string }>(`
      select column_name, privilege_type
      from information_schema.column_privileges
      where table_schema = 'public' and table_name = 'notifications'
        and grantee = 'authenticated' and privilege_type = 'UPDATE'
        and column_name in ('read_at', 'action_required')
      order by 1
    `);
    expect(colGrants.rows.map((r) => r.column_name)).toEqual(["action_required", "read_at"]);

    await expect(asUser(db, OWNER, `select * from public.notification_outbox`)).rejects.toThrow(/permission denied/);

    await expect(asUser(db, OWNER, `select * from public.claim_notification_outbox(10, now())`)).rejects.toThrow(/permission denied/);
  });
});

describe("upgrade path: through 0007 → seed → 0008–0013", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createDb();
    const all = migrationFiles();
    await applyMigrations(
      db,
      all.filter((f) => f <= M0007),
    );
    await seedUpgradeBase(db);
    await applyMigrations(
      db,
      all.filter((f) => f >= M0008),
    );
  }, 90_000);

  it("backfills legacy swap rows to domain columns and remaps pending→requested", async () => {
    const swap = await db.query<{
      assignment_id: string;
      shift_id: string;
      from_employee_id: string;
      status: string;
      note: string | null;
      from_assignment_version: number;
    }>(`
      select assignment_id, shift_id, from_employee_id, status, note, from_assignment_version
      from public.shift_swap_requests where id = 'swap_legacy'
    `);
    expect(swap.rows[0]).toEqual({
      assignment_id: "asn_mig",
      shift_id: "shift_mig",
      from_employee_id: "emp_from",
      status: "requested",
      note: "need cover",
      from_assignment_version: 1,
    });

    const legacy = await db.query<{ column_name: string }>(`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'shift_swap_requests'
        and column_name in ('from_assignment_id', 'reason', 'approved_by')
    `);
    expect(legacy.rows).toEqual([]);
  });

  it("access-review: resolve statuses, unique pending index, no dup on re-reconcile", async () => {
    await db.exec(`
      insert into public.access_review_items (
        id, org_id, set_id, set_name, built_in, status,
        current_permissions, proposed_permissions, reason, expected_fingerprint
      ) values (
        'ari_pending', 'org_mig', 'ps_custom_wm', 'Custom WM', 'workplace_manager', 'pending_owner_review',
        '{roster:view}', '{roster:edit}', 'owner must review', 'fp-1'
      );
    `);

    await expect(
      db.exec(`
        insert into public.access_review_items (
          id, org_id, set_id, set_name, built_in, status,
          current_permissions, proposed_permissions, reason
        ) values (
          'ari_dup', 'org_mig', 'ps_custom_wm', 'Custom WM', 'workplace_manager', 'pending_owner_review',
          '{roster:view}', '{roster:edit}', 'dup'
        );
      `),
    ).rejects.toThrow(/access_review_items_pending_set_uidx/);

    await db.exec(`
      update public.access_review_items
        set status = 'accepted_proposed',
            resolved_by = '${OWNER}',
            resolved_at = now(),
            resolution_note = 'accept catalog'
      where id = 'ari_pending';
    `);

    await db.exec(`
      insert into public.access_review_items (
        id, org_id, set_id, set_name, built_in, status,
        current_permissions, proposed_permissions, reason, resolved_by, resolution_note, alternative_set_id
      ) values
        ('ari_kept', 'org_mig', 'ps_hist_rec', 'Recruiter', 'recruiter', 'kept_custom',
          '{jobs:create}', '{jobs:create}', 'keep', '${OWNER}', 'keep custom', null),
        ('ari_reassign', 'org_mig', 'ps_custom', 'Custom Set', 'recruiter', 'reassigned',
          '{jobs:create}', '{jobs:create}', 'reassign', '${OWNER}', 'move', 'ps_hist_rec'),
        ('ari_dismiss', 'org_mig', 'ps_custom_wm', 'Custom WM', 'workplace_manager', 'dismissed',
          '{roster:view}', '{roster:edit}', 'dismiss', '${OWNER}', 'not relevant', null),
        ('ari_pending2', 'org_mig', 'ps_custom_wm', 'Custom WM', 'workplace_manager', 'pending_owner_review',
          '{roster:view}', '{roster:edit}', 'new pending after resolve', null, null, null);
    `);

    await db.exec(`
      insert into public.access_review_items (
        org_id, set_id, set_name, built_in, status,
        current_permissions, proposed_permissions,
        current_assigned_jobs_only, proposed_assigned_jobs_only, reason
      )
      select
        ps.org_id, ps.id, ps.name, ps.built_in, 'pending_owner_review',
        ps.permissions, ps.permissions, ps.assigned_jobs_only, false,
        're-reconcile probe'
      from public.permission_sets ps
      where ps.id = 'ps_custom_wm'
        and not exists (
          select 1 from public.access_review_items r
          where r.set_id = ps.id and r.status = 'pending_owner_review'
        );
    `);

    const pending = await db.query<{ id: string }>(`
      select id from public.access_review_items
      where set_id = 'ps_custom_wm' and status = 'pending_owner_review'
    `);
    expect(pending.rows.map((r) => r.id)).toEqual(["ari_pending2"]);
  });

  it("messaging: team_conversation_messages client_id uniqueness", async () => {
    await db.exec(`
      insert into public.team_conversations (id, org_id, kind, member_user_ids)
        values ('tc_mig', 'org_mig', 'direct', '["${OWNER}","${EMP_FROM}"]'::jsonb);
      insert into public.team_conversation_messages (id, conversation_id, sender_user_id, body, client_id)
        values ('tcm1', 'tc_mig', '${OWNER}', 'hello', 'client-1');
    `);

    await expect(
      db.exec(`
        insert into public.team_conversation_messages (id, conversation_id, sender_user_id, body, client_id)
          values ('tcm2', 'tc_mig', '${OWNER}', 'hello again', 'client-1');
      `),
    ).rejects.toThrow(/team_conversation_messages_client_idempotency_idx/);
  });

  it("swaps: version conflict then atomic approve withdraws assignment", async () => {
    await db.exec(`
      update public.shift_swap_requests
        set status = 'accepted', responded_at = now()
      where id = 'swap_legacy';
    `);

    const conflict = await asUser<{ r: { ok: boolean; code?: string; error?: string } }>(db, OWNER, `select public.approve_shift_swap_atomic('swap_legacy', 'org_mig', $1::uuid, 1, 99, null) as r`, [
      OWNER,
    ]);
    expect(conflict[0].r.ok).toBe(false);
    expect(conflict[0].r.code).toBe("conflict");

    const ok = await asUser<{
      r: {
        ok: boolean;
        swap: { status: string };
        withdrawn_assignment: { id: string; status: string; version: number };
        new_assignment: { id: string; employee_id: string } | null;
      };
    }>(
      db,
      OWNER,
      `select public.approve_shift_swap_atomic(
        'swap_legacy', 'org_mig', $1::uuid, 1, 1,
        jsonb_build_object(
          'id', 'asn_cover',
          'starts_at', '2026-11-10T09:00:00Z',
          'ends_at', '2026-11-10T17:00:00Z',
          'status', 'accepted',
          'version', 1
        )
      ) as r`,
      [OWNER],
    );
    expect(ok[0].r.ok).toBe(true);
    expect(ok[0].r.swap.status).toBe("approved");
    expect(ok[0].r.withdrawn_assignment).toMatchObject({
      id: "asn_mig",
      status: "withdrawn",
      version: 2,
    });
    expect(ok[0].r.new_assignment).toMatchObject({ id: "asn_cover", employee_id: "emp_to" });

    const rows = await db.query<{ id: string; status: string; version: number }>(`
      select id, status, version from public.shift_assignments
      where id in ('asn_mig', 'asn_cover') order by id
    `);
    expect(rows.rows).toEqual([
      { id: "asn_cover", status: "accepted", version: 1 },
      { id: "asn_mig", status: "withdrawn", version: 2 },
    ]);
  });

  it("extra hours: decide_extra_hours_atomic approves and inserts assignment", async () => {
    await db.exec(`
      insert into public.extra_hours_requests (id, org_id, employee_id, shift_id, status)
        values ('ehr_mig', 'org_mig', 'emp_from', 'shift_eh', 'pending');
    `);

    const decided = await asUser<{
      r: { ok: boolean; request: { status: string }; new_assignment: { id: string } | null };
    }>(
      db,
      OWNER,
      `select public.decide_extra_hours_atomic(
        'ehr_mig', 'org_mig', $1::uuid, true,
        jsonb_build_object(
          'id', 'asn_eh',
          'starts_at', '2026-11-10T17:00:00Z',
          'ends_at', '2026-11-10T19:00:00Z',
          'status', 'accepted',
          'version', 1
        )
      ) as r`,
      [OWNER],
    );
    expect(decided[0].r.ok).toBe(true);
    expect(decided[0].r.request.status).toBe("approved");
    expect(decided[0].r.new_assignment?.id).toBe("asn_eh");

    const again = await asUser<{ r: { ok: boolean; error?: string } }>(db, OWNER, `select public.decide_extra_hours_atomic('ehr_mig', 'org_mig', $1::uuid, false, null) as r`, [OWNER]);
    expect(again[0].r.ok).toBe(false);
    expect(again[0].r.error).toMatch(/already been decided/i);
  });

  it("0012–0013 after 0007 base: attachments + outbox claim/resolve", async () => {
    const bucket = await db.query<{ id: string }>(`
      select id from storage.buckets where id = 'chat-attachments'
    `);
    expect(bucket.rows).toEqual([{ id: "chat-attachments" }]);

    await db.exec(`
      insert into public.chat_attachment_objects (storage_key, mime_type, size_bytes, content_base64)
        values ('upg/k', 'image/png', 8, 'iVBORw0K');
      insert into public.notifications (id, user_id, kind, title, body, href, section, action_required, source_key, idempotency_key, org_id)
        values (
          'n_upg', '${OWNER}', 'shift', 'Cover needed', 'Swap pending', '/employer/roster',
          'workplace', true, 'swap:swap_legacy', 'idem-n-upg', 'org_mig'
        );
      insert into public.notification_outbox (
        id, org_id, user_id, kind, title, body, href, section, action_required,
        source_key, idempotency_key, channels, delivery
      ) values (
        'ob_upg', 'org_mig', '${OWNER}', 'shift', 'Cover needed', 'Swap pending',
        '/employer/roster', 'workplace', true, 'swap:swap_legacy', 'idem-ob-upg',
        array['in_app']::text[], 'pending'
      );
    `);

    const claimed = await asServiceRole<{ id: string; attempts: number; delivery: string }>(db, `select id, attempts, delivery from public.claim_notification_outbox(5, now())`);
    expect(claimed).toEqual([{ id: "ob_upg", attempts: 1, delivery: "pending" }]);

    const cleared = await asServiceRole<{ n: number }>(db, `select public.resolve_notification_source('swap:swap_legacy') as n`);
    expect(cleared[0].n).toBe(1);

    const after = await db.query<{ action_required: boolean; delivery: string }>(`
      select n.action_required, o.delivery
      from public.notifications n
      join public.notification_outbox o on o.source_key = n.source_key
      where n.id = 'n_upg'
    `);
    expect(after.rows[0]).toEqual({ action_required: false, delivery: "cancelled" });
  });
});

describe("upgrade path: through 0011 → apply 0012–0013", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createDb();
    const all = migrationFiles();
    await applyMigrations(
      db,
      all.filter((f) => f <= M0011),
    );
    // Post-0008 schema: seed only what 0012/0013 FKs need (no legacy swap columns).
    await db.exec(readFileSync(path.join(process.cwd(), "supabase", "seed.sql"), "utf8"));
    await db.exec(`
      insert into auth.users (id, email) values ('${OWNER}', 'owner@mig11.test');
      insert into public.profiles (id, email, name)
        values ('${OWNER}', 'owner@mig11.test', 'Migration Owner')
      on conflict (id) do update set email = excluded.email, name = excluded.name;
      insert into public.organisations (id, name, slug, settings, abn, verification_status, verification_source)
        values ('org_mig11', 'Mig11 Org', 'org-mig11', '${ORG_SETTINGS}', '51824753556', 'business_verified', 'manual');
      insert into public.subscriptions (org_id, plan_id, status, provider, current_period_start, current_period_end)
        values ('org_mig11', 'business', 'active', 'mock', now(), now() + interval '30 days');
    `);
    await applyMigrations(
      db,
      all.filter((f) => f >= M0012),
    );
  }, 90_000);

  it("forward-applies bucket, attachment table, and durable notification schema", async () => {
    const bucket = await db.query<{ id: string; public: boolean }>(`
      select id, public from storage.buckets where id = 'chat-attachments'
    `);
    expect(bucket.rows).toEqual([{ id: "chat-attachments", public: false }]);

    const tables = await db.query<{ table_name: string }>(`
      select table_name from information_schema.tables
      where table_schema = 'public'
        and table_name in ('chat_attachment_objects', 'notification_outbox')
      order by 1
    `);
    expect(tables.rows.map((t) => t.table_name)).toEqual(["chat_attachment_objects", "notification_outbox"]);

    await db.exec(`
      insert into public.notification_outbox (
        id, org_id, user_id, kind, title, body, idempotency_key, delivery
      ) values (
        'ob_from_0011', 'org_mig11', '${OWNER}', 'system', 'Hello', 'Body', 'idem-from-0011', 'pending'
      );
    `);

    await expect(
      db.exec(`
        insert into public.notification_outbox (
          id, user_id, kind, title, body, idempotency_key, delivery
        ) values (
          'ob_dup', '${OWNER}', 'system', 'Hello', 'Body', 'idem-from-0011', 'pending'
        );
      `),
    ).rejects.toThrow(/unique|duplicate|idempotency/i);

    const claimed = await asServiceRole<{ id: string }>(db, `select id from public.claim_notification_outbox(1, now())`);
    expect(claimed.map((r) => r.id)).toEqual(["ob_from_0011"]);
  });
});

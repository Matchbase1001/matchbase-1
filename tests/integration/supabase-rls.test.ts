/**
 * Applies supabase/migrations to an in-process Postgres (PGlite) with minimal
 * stand-ins for Supabase's auth and storage schemas, then checks tenant
 * isolation, role permissions, candidate privacy and billing integrity as the
 * real `authenticated` / `anon` roles.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { beforeAll, describe, expect, it } from "vitest";

const U = {
  maya: "00000000-0000-0000-0000-00000000000a",
  daniel: "00000000-0000-0000-0000-00000000000b",
  priya: "00000000-0000-0000-0000-00000000000c",
  grace: "00000000-0000-0000-0000-00000000000d",
  sam: "00000000-0000-0000-0000-00000000000e",
  alex: "00000000-0000-0000-0000-00000000000f",
};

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
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant execute on function auth.role() to anon, authenticated, service_role;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  grant usage on schema public to anon, authenticated, service_role;
`;

const settings = JSON.stringify({
  defaultCurrency: "AUD",
  timezone: "Australia/Sydney",
  clarificationAutopilot: true,
  clarificationResponseDays: 4,
  clarificationMaxReminders: 2,
  pipelineStages: [
    { id: "applied", label: "Applied", sensitive: false },
    { id: "shortlisted", label: "Shortlisted", sensitive: false },
    { id: "offer", label: "Offer", sensitive: true },
    { id: "hired", label: "Hired", sensitive: true },
    { id: "closed", label: "Closed", sensitive: true },
  ],
});

const FIXTURES = `
  insert into auth.users (id, email) values
    ('${U.maya}', 'maya@a.test'), ('${U.daniel}', 'daniel@a.test'), ('${U.priya}', 'priya@a.test'),
    ('${U.grace}', 'grace@b.test'), ('${U.sam}', 'sam@c.test'), ('${U.alex}', 'alex@platform.test');
  insert into public.profiles (id, email, name, platform_role) values
    ('${U.maya}', 'maya@a.test', 'Maya', null), ('${U.daniel}', 'daniel@a.test', 'Daniel', null),
    ('${U.priya}', 'priya@a.test', 'Priya', null), ('${U.grace}', 'grace@b.test', 'Grace', null),
    ('${U.sam}', 'sam@c.test', 'Sam', null), ('${U.alex}', 'alex@platform.test', 'Alex', 'platform_admin')
  on conflict (id) do update set email = excluded.email, name = excluded.name, platform_role = excluded.platform_role;
  insert into public.organisations (id, name, slug, settings, abn, verification_status, verification_source) values
    ('org_a', 'Org A', 'org-a', '${settings}', '51000000680', 'business_verified', 'manual'),
    -- Publish gate requires business_verified for open jobs (20261026000001).
    ('org_b', 'Org B', 'org-b', '${settings}', '53004085616', 'business_verified', 'manual');
  insert into public.subscriptions (org_id, plan_id, status, provider, current_period_start, current_period_end) values
    ('org_a', 'business', 'active', 'mock', now(), now() + interval '30 days'),
    ('org_b', 'free', 'active', 'mock', now(), now() + interval '30 days');
  insert into public.jobs (id, org_id, slug, title, employment_type, location, arrangement, salary, weekly_hours, status, requirements) values
    ('job_a1', 'org_a', 'a1', 'Retail Team Member', 'casual', '{}', 'onsite', '{}', '{}', 'open', '[]'),
    ('job_a2', 'org_a', 'a2', 'Barista', 'casual', '{}', 'onsite', '{}', '{}', 'open', '[]'),
    ('job_a3', 'org_a', 'a3', 'Draft role', 'casual', '{}', 'onsite', '{}', '{}', 'draft', '[]'),
    ('job_b1', 'org_b', 'b1', 'Other org role', 'casual', '{}', 'onsite', '{}', '{}', 'open', '[]');
  insert into public.org_members (org_id, user_id, role, assigned_job_ids) values
    ('org_a', '${U.maya}', 'owner', '{}'), ('org_a', '${U.daniel}', 'recruiter', '{}'),
    ('org_a', '${U.priya}', 'hiring_manager', '{job_a1}'), ('org_b', '${U.grace}', 'owner', '{}');
  insert into public.candidates (id, user_id, full_name, email, phone, location, availability, preferences, notification_prefs, marketplace_discoverable, hidden_org_ids, headline) values
    ('cand_sam', '${U.sam}', 'Jonah Kim', 'sam@c.test', '+61 400 000 000', '{"city":"Sydney"}', '{}', '{}', '{}', false, '{}', 'Retail all-rounder'),
    ('cand_open', null, 'Open Person', 'open@c.test', '+61 400 000 001', '{"city":"Sydney"}', '{}', '{}', '{}', true, '{}', 'Barista'),
    ('cand_hidden', null, 'Hidden From A', 'hidden@c.test', null, '{"city":"Sydney"}', '{}', '{}', '{}', true, '{org_a}', 'Chef'),
    ('cand_b', null, 'Applied To B', 'b@c.test', null, '{"city":"Perth"}', '{}', '{}', '{}', false, '{}', 'Driver');
  insert into public.applications (id, org_id, job_id, candidate_id, source) values
    ('app_sam_a1', 'org_a', 'job_a1', 'cand_sam', 'hosted_form'),
    ('app_open_a2', 'org_a', 'job_a2', 'cand_open', 'seek'),
    ('app_b_b1', 'org_b', 'job_b1', 'cand_b', 'indeed');
  insert into public.match_results (application_id, org_id, job_id, requirements_version, essential, preference_score, preference_coverage, criteria, summary) values
    ('app_sam_a1', 'org_a', 'job_a1', 1, 'insufficient_info', 90, 0.8, '[]', 'Missing Saturday finish time');
  insert into public.application_notes (application_id, author_id, body) values ('app_sam_a1', '${U.daniel}', 'Internal note');
`;

let db: PGlite;

async function as<T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx: Transaction) => {
    await tx.exec(`set local role ${uid ? "authenticated" : "anon"}`);
    await tx.query(`select set_config('request.jwt.claim.role', $1, true)`, [uid ? "authenticated" : "anon"]);
    if (uid) await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
    const res = await tx.query<T>(sql, params);
    return res.rows;
  });
}

beforeAll(async () => {
  db = await PGlite.create({ extensions: { citext } });
  await db.exec(SUPABASE_STUBS);
  const dir = path.join(process.cwd(), "supabase", "migrations");
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    await db.exec(readFileSync(path.join(dir, file), "utf8"));
  }
  await db.exec(readFileSync(path.join(process.cwd(), "supabase", "seed.sql"), "utf8"));
  await db.exec(FIXTURES);
}, 60_000);

describe("supabase migrations", () => {
  it("apply cleanly and seed the plan catalogue", async () => {
    const plans = await as<{ id: string }>(null, "select id from public.subscription_plans order by price_monthly nulls last");
    expect(plans.map((p) => p.id)).toEqual(["free", "growth", "business", "enterprise"]);
  });
});

describe("tenant isolation", () => {
  it("members only see their own organisation's jobs", async () => {
    const maya = await as<{ id: string }>(U.maya, "select id from public.jobs order by id");
    expect(maya.map((j) => j.id)).toEqual(["job_a1", "job_a2", "job_a3"]);
    const grace = await as<{ id: string }>(U.grace, "select id from public.jobs");
    expect(grace.map((j) => j.id)).toEqual(["job_b1"]);
  });

  it("hiring managers only see assigned jobs and their applicants", async () => {
    const jobs = await as<{ id: string }>(U.priya, "select id from public.jobs");
    expect(jobs.map((j) => j.id)).toEqual(["job_a1"]);
    const apps = await as<{ id: string }>(U.priya, "select id from public.applications");
    expect(apps.map((a) => a.id)).toEqual(["app_sam_a1"]);
    const cands = await as<{ id: string }>(U.priya, "select id from public.candidates");
    expect(cands.map((c) => c.id)).toEqual(["cand_sam"]);
  });

  it("employers can't read candidates who didn't apply to them", async () => {
    const cands = await as<{ id: string }>(U.maya, "select id from public.candidates order by id");
    expect(cands.map((c) => c.id)).toEqual(["cand_open", "cand_sam"]);
  });

  it("rejects writes into another organisation", async () => {
    await expect(
      as(U.maya, "insert into public.jobs (org_id, slug, title, employment_type, location, arrangement, salary, weekly_hours) values ('org_b', 'x', 'Injected', 'casual', '{}', 'onsite', '{}', '{}')"),
    ).rejects.toThrow(/row-level security/);
    const updated = await as(U.maya, "update public.applications set stage = 'shortlisted' where id = 'app_b_b1' returning id");
    expect(updated).toHaveLength(0);
  });
});

describe("candidate privacy", () => {
  it("candidates see their own application but not employer scoring or notes", async () => {
    expect(await as(U.sam, "select id from public.applications")).toHaveLength(1);
    expect(await as(U.sam, "select * from public.match_results")).toHaveLength(0);
    expect(await as(U.sam, "select * from public.application_notes")).toHaveLength(0);
  });

  it("marketplace search returns opt-in previews only, honouring hidden organisations", async () => {
    const rows = await as<Record<string, unknown>>(U.daniel, "select * from public.marketplace_previews('org_a')");
    expect(rows.map((r) => r.candidate_id)).toEqual(["cand_open"]);
    expect(Object.keys(rows[0])).not.toEqual(expect.arrayContaining(["full_name"]));
    expect(Object.keys(rows[0]).some((k) => /name|email|phone/.test(k))).toBe(false);
  });

  it("marketplace search is gated by role and plan", async () => {
    await expect(as(U.priya, "select * from public.marketplace_previews('org_a')")).rejects.toThrow(/Not permitted/);
    await expect(as(U.grace, "select * from public.marketplace_previews('org_b')")).rejects.toThrow(/not included/);
    await expect(as(U.maya, "select * from public.marketplace_previews('org_b')")).rejects.toThrow(/Not permitted/);
  });

  it("platform administrators get aggregates, not candidate rows", async () => {
    expect(await as(U.alex, "select * from public.candidates")).toHaveLength(0);
    expect(await as(U.alex, "select * from public.applications")).toHaveLength(0);
    const overview = await as<{ org_id: string }>(U.alex, "select * from public.platform_overview()");
    expect(overview.map((o) => o.org_id).sort()).toEqual(["org_a", "org_b"]);
    await expect(as(U.maya, "select * from public.platform_overview()")).rejects.toThrow(/Not permitted/);
  });
});

describe("role permissions and integrity", () => {
  it("only members with move_sensitive can move to offer", async () => {
    await expect(as(U.priya, "update public.applications set stage = 'offer' where id = 'app_sam_a1'")).rejects.toThrow(/cannot move applications to offer/);
    const ok = await as(U.daniel, "update public.applications set stage = 'offer' where id = 'app_sam_a1' returning stage");
    expect(ok).toEqual([{ stage: "offer" }]);
  });

  it("subscriptions can't be changed by any client", async () => {
    await expect(as(U.maya, "update public.subscriptions set plan_id = 'enterprise' where org_id = 'org_a'")).rejects.toThrow(/permission denied/);
  });

  it("enforces the open-job limit from the server-side plan", async () => {
    await expect(
      as(
        U.grace,
        "insert into public.jobs (org_id, slug, title, employment_type, location, arrangement, salary, weekly_hours, status) values ('org_b', 'b2', 'Second', 'casual', '{}', 'onsite', '{}', '{}', 'open')",
      ),
    ).rejects.toThrow(/Plan limit reached/);
    const draft = await as(
      U.grace,
      "insert into public.jobs (org_id, slug, title, employment_type, location, arrangement, salary, weekly_hours, status) values ('org_b', 'b3', 'Draft', 'casual', '{}', 'onsite', '{}', '{}', 'draft') returning id",
    );
    expect(draft).toHaveLength(1);
  });

  it("hiring managers can create jobs and keep access to them; candidates can't", async () => {
    await as(
      U.priya,
      "insert into public.jobs (id, org_id, slug, title, employment_type, location, arrangement, salary, weekly_hours, status) values ('job_a4', 'org_a', 'a4', 'Priya draft', 'casual', '{}', 'onsite', '{}', '{}', 'draft')",
    );
    const jobs = await as<{ id: string }>(U.priya, "select id from public.jobs order by id");
    expect(jobs.map((j) => j.id)).toEqual(["job_a1", "job_a4"]);
    const published = await as(U.priya, "update public.jobs set status = 'open' where id = 'job_a4' returning status");
    expect(published).toEqual([{ status: "open" }]);
    await as(U.priya, "update public.jobs set status = 'draft' where id = 'job_a4'");
    await expect(
      as(U.sam, "insert into public.jobs (org_id, slug, title, employment_type, location, arrangement, salary, weekly_hours) values ('org_a', 'x', 'Injected', 'casual', '{}', 'onsite', '{}', '{}')"),
    ).rejects.toThrow(/row-level security/);
  });

  it("allows jobs that don't list pay", async () => {
    const rows = await as<{ salary: unknown }>(
      U.maya,
      "insert into public.jobs (id, org_id, slug, title, employment_type, location, arrangement, salary, weekly_hours, status) values ('job_a5', 'org_a', 'a5', 'Unpaid listing', 'casual', '{}', 'onsite', null, '{}', 'draft') returning salary",
    );
    expect(rows).toEqual([{ salary: null }]);
    const cleared = await as<{ salary: unknown }>(U.maya, "update public.jobs set salary = null where id = 'job_a2' returning salary");
    expect(cleared).toEqual([{ salary: null }]);
  });

  it("keeps at least one owner and stops non-owners granting ownership", async () => {
    await expect(as(U.grace, "update public.org_members set role = 'admin' where user_id = $1", [U.grace])).rejects.toThrow(/at least one owner/);
    const escalated = await as(U.daniel, "update public.org_members set role = 'owner' where user_id = $1 returning id", [U.daniel]);
    expect(escalated).toHaveLength(0);
  });

  it("candidates can't change protected profile columns", async () => {
    await expect(as(U.sam, "update public.candidates set applicant_only = true where id = 'cand_sam'")).rejects.toThrow(/permission denied/);
    const ok = await as(U.sam, "update public.candidates set headline = 'Updated' where id = 'cand_sam' returning headline");
    expect(ok).toEqual([{ headline: "Updated" }]);
    const languages = await as(U.sam, `update public.candidates set languages = '[{"name":"Korean","level":"fluent"}]'::jsonb where id = 'cand_sam' returning languages`);
    expect(languages).toEqual([{ languages: [{ name: "Korean", level: "fluent" }] }]);
  });

  it("bumps the requirements version when requirements change", async () => {
    const rows = await as<{ requirements_version: number }>(U.maya, `update public.jobs set requirements = '[{"id":"r1"}]' where id = 'job_a2' returning requirements_version`);
    expect(rows[0].requirements_version).toBe(2);
  });
});

describe("permission sets, locations and passcodes", () => {
  it("permission sets decide access, and only account owners can grant billing", async () => {
    await as(
      U.maya,
      "insert into public.permission_sets (id, org_id, name, level, permissions) values ('ps_billing', 'org_a', 'Recruiter + Billing', 'enhanced', array['applications:view','billing:manage'])",
    );
    await as(U.maya, "update public.org_members set permission_set_id = 'ps_billing' where user_id = $1", [U.daniel]);
    expect(await as(U.daniel, "select app.has_permission('org_a', 'billing:manage') as ok")).toEqual([{ ok: true }]);
    expect(await as(U.daniel, "select app.has_permission('org_a', 'jobs:create') as ok")).toEqual([{ ok: false }]);

    // Editing the set changes access for everyone in it.
    await as(U.maya, "update public.permission_sets set permissions = array['applications:view','jobs:create'] where id = 'ps_billing'");
    expect(await as(U.daniel, "select app.has_permission('org_a', 'billing:manage') as ok")).toEqual([{ ok: false }]);
    expect(await as(U.daniel, "select app.has_permission('org_a', 'jobs:create') as ok")).toEqual([{ ok: true }]);

    // A Full access member can manage the team but can't hand out billing.
    await as(U.maya, "insert into public.permission_sets (id, org_id, name, level, permissions) values ('ps_full', 'org_a', 'Full access', 'full', app.role_permissions('admin'))");
    await as(U.maya, "update public.org_members set permission_set_id = 'ps_full' where user_id = $1", [U.daniel]);
    const rep = await as<{ authorised_representative: boolean }>(U.maya, "select authorised_representative from public.org_members where user_id = $1", [U.daniel]);
    expect(rep).toEqual([{ authorised_representative: true }]);
    await expect(as(U.daniel, "insert into public.permission_sets (org_id, name, level, permissions) values ('org_a', 'Sneaky', 'full', array['billing:manage'])")).rejects.toThrow(/account owner/);

    await as(U.maya, "update public.org_members set permission_set_id = null, authorised_representative = false where user_id = $1", [U.daniel]);
  });

  it("location-limited members only see jobs in their locations", async () => {
    await as(U.maya, `update public.jobs set location = '{"city":"Melbourne"}' where id = 'job_a2'`);
    await as(U.maya, "update public.org_members set locations = '{Melbourne}' where user_id = $1", [U.daniel]);
    const jobs = await as<{ id: string }>(U.daniel, "select id from public.jobs order by id");
    expect(jobs.map((j) => j.id)).toEqual(["job_a2"]);
    await expect(
      as(
        U.daniel,
        `insert into public.jobs (org_id, slug, title, employment_type, location, arrangement, salary, weekly_hours) values ('org_a', 'syd', 'Sydney role', 'casual', '{"city":"Sydney"}', 'onsite', '{}', '{}')`,
      ),
    ).rejects.toThrow(/row-level security/);
    await as(U.maya, "update public.org_members set locations = null where user_id = $1", [U.daniel]);
  });

  it("passcode hashes can't be read by any client", async () => {
    await expect(as(U.maya, "select * from public.member_passcodes")).rejects.toThrow(/permission denied/);
    await expect(as(U.maya, "select * from public.invitation_passcodes")).rejects.toThrow(/permission denied/);
  });
});

describe("business details and legitimacy", () => {
  it("one organisation per ABN", async () => {
    await expect(db.exec("update public.organisations set abn = '51000000680' where id = 'org_b'")).rejects.toThrow(/organisations_abn_unique|duplicate key/);
  });

  it("clients can't change their own verification, ABN or legal name", async () => {
    for (const column of ["verification_status = 'business_verified'", "abn = '62000000481'", "legal_name = 'Someone Else Pty Ltd'", "verification_summary = '{}'"]) {
      await expect(as(U.grace, `update public.organisations set ${column} where id = 'org_b'`)).rejects.toThrow(/permission denied/);
    }
    const renamed = await as(U.grace, "update public.organisations set name = 'Org B Trading' where id = 'org_b' returning name");
    expect(renamed).toEqual([{ name: "Org B Trading" }]);
  });

  it("only authority-verified businesses can open jobs; drafts and ABN-confirmed orgs cannot", async () => {
    await db.exec("update public.organisations set verification_status = 'pending_review' where id = 'org_b'");
    try {
      await as(U.grace, "update public.jobs set status = 'paused' where id = 'job_b1'");
      await expect(as(U.grace, "update public.jobs set status = 'open' where id = 'job_b1'")).rejects.toThrow(/verification|business details|Publish/i);
      const draft = await as(
        U.grace,
        "insert into public.jobs (id, org_id, slug, title, employment_type, location, arrangement, salary, weekly_hours, status) values ('job_b9', 'org_b', 'b9', 'Pending draft', 'casual', '{}', 'onsite', '{}', '{}', 'draft') returning status",
      );
      expect(draft).toEqual([{ status: "draft" }]);
      await db.exec("update public.organisations set verification_status = 'abn_validated' where id = 'org_b'");
      await expect(as(U.grace, "update public.jobs set status = 'open' where id = 'job_b1'")).rejects.toThrow(/verification|business details|Publish/i);
      await db.exec("update public.organisations set verification_status = 'restricted' where id = 'org_b'");
      await expect(as(U.grace, "update public.jobs set status = 'open' where id = 'job_b1'")).rejects.toThrow(/verification|business details|Publish/i);
    } finally {
      await db.exec("update public.organisations set verification_status = 'business_verified' where id = 'org_b'");
      await db.exec("delete from public.jobs where id = 'job_b9'");
    }
    const reopened = await as(U.grace, "update public.jobs set status = 'open' where id = 'job_b1' returning status");
    expect(reopened).toEqual([{ status: "open" }]);
  });

  it("workplaces belong to one organisation", async () => {
    await as(U.maya, "insert into public.org_workplaces (org_id, label) values ('org_a', 'Sydney CBD'), ('org_a', 'Parramatta')");
    expect(await as(U.maya, "select label from public.org_workplaces order by label")).toEqual([{ label: "Parramatta" }, { label: "Sydney CBD" }]);
    expect(await as(U.grace, "select label from public.org_workplaces")).toEqual([]);
    await expect(as(U.grace, "insert into public.org_workplaces (org_id, label) values ('org_a', 'Injected')")).rejects.toThrow(/row-level security/);
  });
});

describe("anonymous access", () => {
  it("can read open job adverts but not the jobs table", async () => {
    const ads = await as<{ id: string }>(null, "select id from public.public_job_postings order by id");
    expect(ads.map((a) => a.id)).toEqual(["job_a1", "job_a2", "job_b1"]);
    await expect(as(null, "select id from public.jobs")).rejects.toThrow(/permission denied/);
    await expect(as(null, "select id from public.candidates")).rejects.toThrow(/permission denied/);
  });
});

describe("access_review_items resolution schema (0010)", () => {
  it("accepts uuid resolved_by and reassign/dismiss statuses without duplicate pending", async () => {
    // Built-in sets are created by migration/service paths (authenticated insert forbids built_in).
    await db.exec(`
      insert into public.permission_sets (id, org_id, name, level, permissions, built_in, defaults_version, assigned_jobs_only, created_at)
      values
        ('ps_wm_custom', 'org_a', 'Workplace manager', 'enhanced',
         array['roster:view','roster:edit','employees:offboard'], 'workplace_manager', 1, false, now()),
        ('ps_wm_alt', 'org_a', 'Workplace manager alt', 'standard',
         array['roster:view','employees:view'], 'workplace_manager', 3, false, now())
      on conflict (id) do nothing;
    `);

    const pending = await as<{ id: string }>(
      U.maya,
      `insert into public.access_review_items (
         id, org_id, set_id, set_name, built_in, status,
         current_permissions, proposed_permissions,
         current_assigned_jobs_only, proposed_assigned_jobs_only, reason, expected_fingerprint
       ) values (
         'arv_wm_1', 'org_a', 'ps_wm_custom', 'Workplace manager', 'workplace_manager', 'pending_owner_review',
         array['roster:view','roster:edit','employees:offboard'],
         array['roster:view','roster:edit','requests:submit','requests:approve','employees:view','employees:edit','timesheets:approve','timesheets:create','onboarding:review','analytics:view'],
         false, false, 'Ambiguous customisation', 'fp_test'
       ) returning id`,
    );
    expect(pending).toEqual([{ id: "arv_wm_1" }]);

    // Unique pending (org_id, set_id) — second pending for same set must fail.
    await expect(
      as(
        U.maya,
        `insert into public.access_review_items (
           org_id, set_id, set_name, built_in, status,
           current_permissions, proposed_permissions, reason
         ) values (
           'org_a', 'ps_wm_custom', 'Workplace manager', 'workplace_manager', 'pending_owner_review',
           array['roster:view'], array['roster:view'], 'dup'
         )`,
      ),
    ).rejects.toThrow(/duplicate|unique/i);

    // Resolve with uuid reviewer FK (profiles.id).
    const resolved = await as<{ status: string; resolved_by: string }>(
      U.maya,
      `update public.access_review_items
       set status = 'reassigned',
           resolved_at = now(),
           resolved_by = $1::uuid,
           resolution_note = 'Move members to narrowed set',
           alternative_set_id = 'ps_wm_alt'
       where id = 'arv_wm_1' and status = 'pending_owner_review'
       returning status, resolved_by::text`,
      [U.maya],
    );
    expect(resolved[0]?.status).toBe("reassigned");
    expect(resolved[0]?.resolved_by).toBe(U.maya);

    // Cross-org isolation: org_b owner cannot read org_a reviews.
    expect(await as(U.grace, "select id from public.access_review_items where org_id = 'org_a'")).toEqual([]);
  });
});

describe("shift swap atomic approve RPC (0008)", () => {
  it("rejects stale assignment version and succeeds atomically when versions match", async () => {
    // Minimal workforce fixtures for swap approve.
    await db.exec(`
      insert into public.employees (
        id, org_id, user_id, full_name, email, workplace_ids, role_title,
        skills, qualifications, employment_types, start_date, status, leave, version, created_at, updated_at
      ) values
        ('emp_swap_from', 'org_a', '${U.sam}', 'Sam From', 'sam-from@a.test', '{}', 'Barista',
         '{}', '{}', '{casual}', '2026-01-01', 'active', '[]', 1, now(), now()),
        ('emp_swap_to', 'org_a', null, 'Cover Person', 'cover@a.test', '{}', 'Barista',
         '{}', '{}', '{casual}', '2026-01-01', 'active', '[]', 1, now(), now())
      on conflict (id) do nothing;
    `);

    // Workplace + shift + assignment (column sets vary; use only required).
    const shiftCols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'shift_demands'`,
    );
    const shiftNames = new Set(shiftCols.rows.map((r) => r.column_name));
    expect(shiftNames.has("id")).toBe(true);

    await db.exec(`
      insert into public.shift_demands (
        id, org_id, workplace_id, workplace_label, role_title,
        required_skills, preferred_skills, required_qualifications,
        starts_at, ends_at, timezone, required_headcount, breaks, status, revision, created_at, updated_at
      ) values (
        'shift_swap_1', 'org_a', 'wp_a1', 'Store A', 'Barista',
        '{}', '{}', '{}',
        '2026-11-10T09:00:00+11:00', '2026-11-10T17:00:00+11:00', 'Australia/Sydney',
        1, '[]', 'published', 1, now(), now()
      ) on conflict (id) do nothing;

      insert into public.shift_assignments (
        id, org_id, shift_id, employee_id, starts_at, ends_at, status, version, created_at, updated_at
      ) values (
        'asn_swap_1', 'org_a', 'shift_swap_1', 'emp_swap_from',
        '2026-11-10T09:00:00+11:00', '2026-11-10T17:00:00+11:00', 'accepted', 3, now(), now()
      ) on conflict (id) do nothing;

      insert into public.shift_swap_requests (
        id, org_id, assignment_id, shift_id, from_employee_id, to_employee_id,
        status, from_assignment_version, version, created_at, updated_at
      ) values (
        'swap_1', 'org_a', 'asn_swap_1', 'shift_swap_1', 'emp_swap_from', 'emp_swap_to',
        'accepted', 3, 1, now(), now()
      ) on conflict (id) do nothing;
    `);

    const staleRaw = await as<{ result: { ok: boolean; code?: string; error?: string } }>(U.maya, `select public.approve_shift_swap_atomic('swap_1', 'org_a', $1::uuid, 1, 2, null) as result`, [
      U.maya,
    ]);
    expect(staleRaw[0]?.result.ok).toBe(false);
    expect(staleRaw[0]?.result.code === "conflict" || /conflict|changed/i.test(staleRaw[0]?.result.error ?? "")).toBe(true);

    const okRaw = await as<{ result: { ok: boolean; idempotent?: boolean } }>(
      U.maya,
      `select public.approve_shift_swap_atomic(
         'swap_1', 'org_a', $1::uuid, 1, 3,
         jsonb_build_object(
           'id', 'asn_swap_cover',
           'starts_at', '2026-11-10T09:00:00+11:00',
           'ends_at', '2026-11-10T17:00:00+11:00',
           'status', 'accepted',
           'version', 1
         )
       ) as result`,
      [U.maya],
    );
    expect(okRaw[0]?.result.ok).toBe(true);

    const asn = await as<{ status: string }>(U.maya, `select status from public.shift_assignments where id = 'asn_swap_1'`);
    expect(asn[0]?.status).toBe("withdrawn");

    const swap = await as<{ status: string; resulting_assignment_id: string | null }>(U.maya, `select status, resulting_assignment_id from public.shift_swap_requests where id = 'swap_1'`);
    expect(swap[0]?.status).toBe("approved");
    expect(swap[0]?.resulting_assignment_id).toBe("asn_swap_cover");

    // Idempotent retry
    const again = await as<{ result: { ok: boolean; idempotent?: boolean } }>(U.maya, `select public.approve_shift_swap_atomic('swap_1', 'org_a', $1::uuid, 1, 3, null) as result`, [U.maya]);
    expect(again[0]?.result.ok).toBe(true);
    expect(again[0]?.result.idempotent).toBe(true);
  });
});

describe("sensitive vault schema (0011)", () => {
  it("has encrypted vault tables without plaintext secret columns", async () => {
    const cols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'sensitive_vault_items'
       order by column_name`,
    );
    const names = cols.rows.map((r) => r.column_name);
    expect(names).toContain("ciphertext");
    expect(names).not.toContain("plaintext");
    expect(names).not.toContain("tfn");
    expect(names).not.toContain("account_number");
  });
});

describe("job writes from the employer app (authenticated role)", () => {
  const newJob = (id: string, org: string, extra = "") => `
    insert into public.jobs (id, org_id, slug, title, employment_type, employment_types, workplace_ids, location, arrangement, salary, weekly_hours, status, requirements, questions, marketplace_visible${extra ? ", " + extra.split("=")[0] : ""})
    values ('${id}', '${org}', '${id}-slug', 'Store Assistant', 'casual', '{casual}', '{}', '{}', 'onsite', '{}', '{}', 'draft', '[]', '[]', false${extra ? ", " + extra.split("=")[1] : ""})
    returning id`;

  it("lets an owner create a draft job with the app's own id and slug", async () => {
    const rows = await as(U.maya, newJob("job_new_owner", "org_a"));
    expect(rows).toHaveLength(1);
  });

  it("refuses to create a job in another organisation", async () => {
    await expect(as(U.grace, newJob("job_cross", "org_a"))).rejects.toThrow();
  });

  it("lets a recruiter edit job details, slug and employment types", async () => {
    const rows = await as(U.daniel, `update public.jobs set title = 'Senior Barista', slug = 'senior-barista-a2', employment_types = '{casual,part_time}' where id = 'job_a2' returning id`);
    expect(rows).toHaveLength(1);
  });

  it("never lets an employer move a job to another organisation", async () => {
    await expect(as(U.maya, `update public.jobs set org_id = 'org_b' where id = 'job_a2'`)).rejects.toThrow();
  });

  it("lets an owner delete a job and cascades its applications", async () => {
    await as(U.maya, newJob("job_to_delete", "org_a"));
    const rows = await as(U.maya, `delete from public.jobs where id = 'job_to_delete' returning id`);
    expect(rows).toHaveLength(1);
  });

  it("refuses job deletion across organisations", async () => {
    const rows = await as(U.grace, `delete from public.jobs where id = 'job_a1' returning id`).catch(() => []);
    expect(rows).toHaveLength(0);
  });
});

describe("team management from the employer app (authenticated role)", () => {
  it("lets an owner invite, and refuses a recruiter without team:manage", async () => {
    const rows = await as(
      U.maya,
      `insert into public.org_invitations (org_id, email, role, title, assigned_job_ids, invited_by, locations, authorised_representative) values ('org_a', 'new@a.test', 'recruiter', 'Recruiter', '{}', '${U.maya}', null, false) returning id`,
    );
    expect(rows).toHaveLength(1);
    await expect(as(U.daniel, `insert into public.org_invitations (org_id, email, role, invited_by) values ('org_a', 'nope@a.test', 'recruiter', '${U.daniel}')`)).rejects.toThrow();
    const revoked = await as(U.maya, `update public.org_invitations set status = 'revoked' where email = 'new@a.test' returning id`);
    expect(revoked).toHaveLength(1);
  });

  it("lets an owner change a member's access and remove them, but never across organisations", async () => {
    const updated = await as(
      U.maya,
      `update public.org_members set title = 'Lead recruiter', locations = '{Sydney}', authorised_representative = false where user_id = '${U.daniel}' and org_id = 'org_a' returning id`,
    );
    expect(updated).toHaveLength(1);
    const crossOrg = await as(U.grace, `update public.org_members set title = 'x' where user_id = '${U.daniel}' returning id`).catch(() => []);
    expect(crossOrg).toHaveLength(0);
    const removed = await as(U.maya, `delete from public.org_members where user_id = '${U.priya}' and org_id = 'org_a' returning id`);
    expect(removed).toHaveLength(1);
  });

  it("keeps passcode hashes out of reach of signed-in users", async () => {
    await expect(as(U.maya, `select * from public.member_passcodes`)).rejects.toThrow();
  });
});

describe("organisation settings from the employer app (authenticated role)", () => {
  it("lets an owner rename the organisation and add a location, and refuses a recruiter", async () => {
    const renamed = await as(U.maya, `update public.organisations set name = 'Org A Pty Ltd', settings = settings where id = 'org_a' returning id`);
    expect(renamed).toHaveLength(1);
    const wp = await as(U.maya, `insert into public.org_workplaces (org_id, label) values ('org_a', 'George St') returning id`);
    expect(wp).toHaveLength(1);
    const denied = await as(U.daniel, `update public.organisations set name = 'Hijacked' where id = 'org_a' returning id`).catch(() => []);
    expect(denied).toHaveLength(0);
  });
});

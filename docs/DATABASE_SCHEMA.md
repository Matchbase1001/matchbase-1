# Database schema

Postgres on Supabase. Source of truth:

- `supabase/migrations/20261011000001_schema.sql` — enums, tables, indexes, `updated_at` and requirements-version triggers.
- `supabase/migrations/20261011000002_security.sql` — permission helpers, integrity triggers, grants, RLS policies, the public job view, marketplace and admin RPCs, storage bucket.
- `supabase/seed.sql` — plan catalogue.

The TypeScript domain model in `src/lib/domain/types.ts` mirrors these tables (camelCase there, snake_case here). The demo adapter stores the same shapes in JSON.

> The runtime does not read from Supabase yet (see `docs/ARCHITECTURE.md`). The migrations are applied and exercised by `tests/integration/supabase-rls.test.ts` on PGlite.

## Conventions

- Primary keys are `text` (default `gen_random_uuid()::text`) so seed and fixture ids port directly. References to auth users are `uuid` (`auth.users.id`).
- Flexible, versioned structures (requirements, availability, preferences, criteria) are `jsonb`, validated in application code with Zod before writing.
- Every organisation-owned table carries `org_id` for policy checks and indexing.
- `created_at` / `updated_at` are `timestamptz`; `touch_updated_at` maintains `updated_at`.
- Demo records carry `is_demo` where relevant so they can be cleaned up.

## Enums

`org_role`, `plan_id`, `job_status`, `employment_type`, `work_arrangement`, `pipeline_stage`, `application_source`, `essential_outcome`, `search_status`, `consent_type`, `clarification_status`, `clarification_answer_type`, `interview_format`, `interview_status`, `subscription_status`, `billing_provider` (`mock` | `stripe`).

## Tables

### Identity and organisations

| Table             | Purpose                                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `profiles`        | One row per auth user: email, name, `platform_role`.                                                                             |
| `organisations`   | Employer tenants; `settings` jsonb (timezone, default currency, clarification autopilot and response window, pipeline settings). Business details: unique `abn`, `legal_name`, `trading_name`, and `verification_status` / `_source` / `_checked_at` / `_summary` (no client update grant). |
| `org_workplaces`  | Stores or sites run by an organisation, separate from the legal entity.                                                          |
| `org_members`     | User ↔ organisation with `org_role`, title and `assigned_job_ids` (hiring managers).                                             |
| `org_invitations` | Pending/accepted/revoked team invitations. One pending invitation per email per org.                                             |

### Jobs and candidates

| Table               | Purpose                                                                                                                                                                                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `jobs`              | Vacancy details, `requirements` (jsonb), `questions` (jsonb), `requirements_version` (bumped by trigger), marketplace visibility, public slug.                                                                                                                  |
| `candidates`        | Candidate profile. `applicant_only` marks people who applied without creating a profile — never discoverable. Marketplace flags: `marketplace_discoverable`, `marketplace_paused`, `hidden_org_ids`. Freshness timestamps for profile, availability and salary. |
| `consent_events`    | Append-only consent history (grant/withdraw with context).                                                                                                                                                                                                      |
| `deletion_requests` | Candidate-initiated deletion requests (processing workflow not built yet).                                                                                                                                                                                      |

### Applications and matching

| Table                       | Purpose                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `applications`              | Candidate ↔ job, `source`, `stage`, answers, `facts` with provenance, overrides, `marked_for_review`.              |
| `application_stage_changes` | Pipeline history.                                                                                                  |
| `application_notes`         | Internal notes — never visible to candidates.                                                                      |
| `application_documents`     | Metadata for files in the private `application-documents` bucket.                                                  |
| `match_results`             | Persisted per-criterion results and outcome (for large jobs / background matching).                                |
| `matching_runs`             | Audit of each recalculation: job, requirements version, trigger, applications evaluated, outcome counts, duration. |
| `clarification_requests`    | Targeted questions for missing information; one pending request per application/requirement/attribute.             |
| `import_jobs`               | CSV import runs: totals for imported, duplicate and error rows, plus per-row errors.                               |

### Pipeline tools

`shortlists`, `saved_filters`, `interviews`, `interview_feedback`, `talent_pools`, `talent_pool_members`, `candidate_invitations`.

### Planning

| Table              | Purpose                                                                             |
| ------------------ | ----------------------------------------------------------------------------------- |
| `hiring_scenarios` | Saved What-if requirement sets. Never modify the live job until explicitly applied. |

### Billing

| Table                | Purpose                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `subscription_plans` | Plan catalogue (seeded from `seed.sql`).                                                                 |
| `subscriptions`      | One per organisation. Written only by the service role (Stripe webhooks); no client write grants.        |
| `invoices`           | Provider (`mock` or `stripe`), amounts, status.                                                          |
| `usage_events`       | Metering: applications processed, matching runs, clarifications sent (`ai_extraction` reserved, unused). |
| `stripe_events`      | Webhook event ids for idempotency.                                                                       |

### Operations and compliance

`notifications`, `audit_logs` (actor, action, target, metadata), `data_access_logs` (who viewed which candidate and why — visible to the candidate), `support_issues`.

## Security model (summary)

Full detail in `docs/SECURITY.md`.

- All privileges are revoked from `anon` and `authenticated`, then granted per table and, for sensitive tables, **per column** (e.g. candidates can update their own profile fields but not `applicant_only`, `user_id` or `is_demo`).
- RLS is enabled on every table. Policies call helpers in the `app` schema:
  - `app.role_permissions(role)` / `app.has_permission(org, permission)` — mirror `src/server/auth/permissions.ts` (parity is unit tested).
  - `app.can_access_job(job)` / `app.can_job_permission(job, permission)` — hiring managers only reach assigned jobs.
  - `app.current_candidate_id()`, `app.is_platform_admin()`, `app.shares_org_with(user)`.
  - `app.effective_plan(org)` / `app.org_has_feature(org, feature)` — entitlements from the subscription row, never from the client.
- Integrity triggers: open-job limit per plan, offer/hired require `applications:move_sensitive`, an organisation always keeps an owner, child rows must belong to the same organisation as their job.
- `public_job_postings` view exposes only open jobs' public fields to anonymous visitors.
- `marketplace_previews(org, limit)` returns anonymised previews of opted-in, non-paused, non-hidden, non-applicant-only candidates, gated by role and plan.
- `platform_overview()` returns aggregates only, and only to platform admins.

## Key indexes

Applications by `(org_id, job_id, stage)` and `(org_id, applied_at desc)`; match results by `(job_id, essential, preference_score desc)`; pending clarifications unique per `(application_id, requirement_id, attribute)`; discoverable candidates (partial index); interviews by `(org_id, scheduled_at)`; audit and data-access logs by time.

## Applying the migrations

With the Supabase CLI linked to a project:

```bash
supabase db push            # applies supabase/migrations
psql "$DATABASE_URL" -f supabase/seed.sql
```

Profile bootstrap: migration `20261104000014_hiring_onboarding_adapter.sql` adds `handle_new_auth_user` (trigger on `auth.users`) plus signup actions that upsert `profiles` and create org/candidate rows via service role (`src/server/auth/account-bootstrap.ts`). The demo dataset (`src/server/demo/seed.ts`) still has no SQL export.

Hiring adapter notes in the same migration: `application_source` gains `auto_apply_policy`; `jobs.employment_types` and `jobs.workplace_ids` align domain multi-type / handoff IDs. Offer flat terms live in `offers.terms` jsonb (mapped by `src/lib/workforce/offer-map.ts`).

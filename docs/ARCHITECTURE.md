# Architecture

## Stack

Next.js 16 (App Router, Turbopack, React 19, Server Components and Server Actions), TypeScript strict, Tailwind CSS v4 with CSS-variable tokens, Radix primitives with shadcn-style components, TanStack Table, React Hook Form + Zod, Recharts, Lucide icons, Geist fonts. Supabase (Postgres, Auth, Storage, RLS) and Stripe are the production integrations. Vitest, PGlite and Playwright for tests.

## Layers

```
src/
  app/                 Routes. Pages are server components that call queries; mutations go through server actions.
    (marketing)/       Public site: `/`, `/hiring`, `/teams`, `/pricing` (product overview)
    (auth)/            Login, signup
    (public)/          Hosted apply form, applicant status link, team invitation join
    app/hiring|teams   Authenticated product entries (no collision with public marketing)
    employer/          Employer implementation routes (Hiring + Teams manage)
    candidate/         Candidate / Teams My work / personal Job Search
    admin/             Platform admin (aggregates only)
    api/stripe/webhook Stripe webhook
    api/internal/offboarding/run  Cron worker (OFFBOARDING_JOB_SECRET)
  components/          UI. `ui/` holds the design-system primitives; feature folders hold composed components.
  lib/                 Pure domain logic, no I/O. Safe to unit test and to import from client code.
    products/          Hiring vs Teams entitlements, routing, preferences (see docs/PRODUCT_ROUTE_MAP.md)
    matching/          evaluate.ts (two-stage engine), two-way.ts, clarification.ts, units.ts
    simulator/         Scenario levers and simulation
    fairness/          Protected-characteristic guard
    import/            CSV mapping and validation
    extraction/        Rule-based resume text suggestions
    billing/plans.ts   Plan catalogue, entitlement and limit checks
  server/              Server-only code (`import "server-only"`).
    auth/              Session, permissions, signed tokens, password hashing
    actions/           Server actions — validate input, authorise, mutate, audit, revalidate
    queries/           Read models for pages (filtering, pagination, aggregates)
    services/          Matching cache, clarifications, billing, storage, audit/notifications
    demo/              Demo data adapter (seed + JSON-backed store)
    db/                Data-mode factory + workforce repository (demo | supabase)
    supabase/          Supabase clients (user-scoped and service-role)
  config/              brand.ts (public branding), env.ts (validated server env)
  proxy.ts             Optimistic redirect for signed-out visitors only
supabase/              Migrations (schema, security/RLS) and plan seed
tests/                 unit/, integration/ (incl. RLS on PGlite), e2e/ (Playwright)
```

Rules the code follows:

- **Domain logic is pure.** `lib/` functions take data and return results. Matching and simulation have no knowledge of storage or UI.
- **Every entry point authorises on the server.** Pages call `requireEmployer(permission?)`, `requireCandidate()` or `requirePlatformAdmin()`; job-scoped access goes through `assertJobAccess` / `visibleJobs` (hiring managers only see assigned jobs). Server actions re-check permissions and plan entitlements, never trusting the client. `proxy.ts` only redirects signed-out users — it is not a security boundary.
- **Server actions return `ActionResult`.** `run()` wraps each action; expected failures throw `UserFacingError` (shown to the user), unexpected failures are logged and reported generically. Nothing is silently swallowed.
- **Entitlements come from the server-side subscription** (`ctx.plan`, `ctx.hasFeature`). A cancelled or lapsed subscription falls back to Free.

## Rendering model

Marketing pages are static. Everything else is dynamically rendered per request because it depends on the session, the organisation and the plan. Cache Components are off (`cacheComponents: false` in `next.config.ts`): per-user dashboards gain little from caching, and caching authorised data is an easy way to leak it across users. Expensive work is cached explicitly instead (per-job match results, see below). Mutations call `revalidatePath` and the client calls `router.refresh()`.

## Data adapters

`APP_DATA_MODE` selects the storage backend (`demo` by default, or `supabase`). The factory lives in `src/server/db/` (`getWorkforceRepo()`, `dataMode()`, `assertProductionStorageConfigured()`). **Demo never receives production writes:** when mode is `supabase`, failures throw `StorageError` (`not_configured` | `unavailable` | `conflict` | `forbidden`) and must not fall back to the demo store. Calling `db()` / `commit()` under `APP_DATA_MODE=supabase` throws `StorageError(forbidden)` (test-only escape hatch: `__withDemoStoreAccessForTests`).

**Auth:** demo mode uses the HMAC session cookie as identity. Supabase mode loads identity from Supabase Auth (`userClient` + `profiles`); the Matchbase cookie only stores active-org preference and never authorises alone (`src/server/auth/supabase-context.ts`).

**Scheduled offboarding:** durable jobs on `scheduled_workforce_jobs` with atomic `claim_scheduled_workforce_job`. Execution is via `src/server/jobs/offboarding-runner.ts` and `POST /api/internal/offboarding/run` (Bearer `OFFBOARDING_JOB_SECRET` or `CRON_SECRET`), using `getJobsWorkforceRepo()` (service-role) for all job/employee/case/membership/assignment writes. Cases track `executionProgress` so retries finish revoke/withdraw after a partial crash; stuck `running` jobs recover after lease TTL (`20261104000004_offboarding_worker_recovery.sql`). The former server action `processDueOffboardingJobs` refuses to process jobs.

**Durable notifications / audit:** `getNotificationsRepo()` (demo + supabase) enqueues `notification_outbox` rows with idempotency keys, creates in-app `notifications` (section / action_required / source_key), and never claims email delivered without a provider acceptance id. Process due rows via `processDueNotificationOutbox` / `POST /api/internal/notifications/run` (same cron secret family). Resolving a request clears `actionRequired` and cancels pending outbox reminders (`resolve_notification_source`). Migration `20261104000013_durable_notifications.sql`. Sync `notify()` / `audit()` remain demo-store only and throw under supabase.

**Attendance corrections + shift self-read:** `attendance_corrections` columns match domain (`related_event_ids`, `requested_by`, …) via `20261104000005_attendance_corrections_domain_and_shift_self_read.sql`. Repo methods `list/get/insert/upsertAttendanceCorrection` and `markPayRunNeedsRecalculation` (service-role for pay-run status). Employees can SELECT their own `shift_demands` / `shift_assignments` without org membership.

**Built-in permission reconciliation:** Catalog version `BUILT_IN_DEFAULTS_VERSION` (v3). Untouched historical fingerprints are auto-narrowed; ambiguous built-in customisations become `access_review_items` (never silently claimed migrated). Payroll operator / approver / desk presets are first-class built-ins. See `src/lib/access/reconcile-built-in-sets.ts` and migration `20261104000007`.

**Payable time:** Planned draft + completed attendance evidence (including exact-match hours) submits for review. Approved + unchanged inputs keeps approval. Approved + changed inputs revokes approval. Clock-out retries reconcile the session for that clock_out event id (`completedIntervalForClockOutEvent`), not merely the latest completed session.

### Demo adapter (default)

`src/server/demo/store.ts` holds the whole dataset in memory and persists it to `.data/demo-state.json` (debounced, atomic rename). It is generated by `seed.ts` from a seeded PRNG, so it is reproducible. It is **single-process only**: on serverless or multi-instance hosting each instance would have its own copy. It exists so the full product is usable without external services, and so every feature has real behaviour behind it rather than mock responses. `createDemoWorkforceRepo()` wraps `db()` / `wf()` / `commit()` for workforce reads/writes.

Uploaded documents are stored under `.data/uploads` and only served through access-checked route handlers that log a data-access record.

### Enabling Supabase mode

1. Apply migrations under `supabase/migrations` to your project (schema, RLS, permission helpers mirroring `permissions.ts`, private storage bucket).
2. Set:
   - `APP_DATA_MODE=supabase`
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only; never `NEXT_PUBLIC_`)
3. Boot checks credentials: if mode is `supabase` and any of those three are missing, startup throws listing the exact missing variables. With all three present, the app boots and `getWorkforceRepo()` returns the Supabase implementation (`userClient()` for RLS-scoped work; `serviceClient()` only for trusted server paths).

### Failure behaviour (no silent fallback)

- Missing Supabase env in supabase mode → `StorageError` / boot `Error` with `not_configured` semantics; **do not** switch to demo.
- Supabase unavailable, RLS denial, or optimistic-version conflict → `StorageError` (`unavailable` | `forbidden` | `conflict`); callers surface the error.
- `APP_DATA_MODE=demo` is unchanged and never writes through the Supabase clients.

### Still to migrate onto the repo

Attendance, offboarding cases/jobs, and core workforce list/upsert paths use `getWorkforceRepo()`. Employer Schedule / My Team / Timesheets / Payroll overview / Notifications layout reads go through `loadOrgWorkforce` / `listNotificationsForUser` (mode-aware). Remaining production cutover work:

1. Replace remaining query/action data access (pay runs, invitations, employee portal extras) with the repo / Supabase clients. Hiring + team messaging use `getMessagingRepo()` (migration `20261104000009`); attachments prefer private Storage `chat-attachments` with DB fallback (`20261104000012`); notify/audit persist under supabase. Apply RLS/Storage live with project auth (**B**). No realtime channel.
2. Seed and verify live Supabase Auth orgs/memberships/employment for Workplace journeys.
3. Move document storage to the `application-documents` bucket.
4. Move the rate limiter and Stripe webhook de-duplication to Postgres (`stripe_events` table exists).
5. See `docs/PAYROLL_DEPENDENCIES.md` for payroll/STP/super/payment buckets.

## Matching pipeline

1. Requirements are stored on the job with a `requirementsVersion` that increments on every change (a database trigger does the same in Supabase).
2. `services/matching.ts` evaluates all applications for a job on demand and caches results keyed by job id, requirements version and a per-job data epoch (bumped by `commit(changedJobIds)` when answers, profiles or applications change). Evaluating ~2,400 applications takes milliseconds, so this runs inline; each recompute is recorded as a matching run.
3. Clarification answers are stored as facts with `clarification` provenance and invalidate the job's cache, so the employer sees the updated outcome on the next load.
4. The simulator evaluates a candidate requirement set with the same engine without saving anything to the job.

## Billing

`services/billing.ts` has three modes:

- **stripe** (both `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` set): Checkout for new subscriptions, Customer Portal for changes, signed webhooks (`/api/stripe/webhook`) update the subscription and invoices. Webhook failures return 500 so Stripe retries.
- **mock** (demo mode without Stripe): plan changes apply immediately, create an invoice marked `provider: "mock"`, and are audited as simulated. The UI labels them as simulated.
- **unavailable**: anything else — billing actions fail with a clear message.

Not yet verified against a live Stripe account.

## Notifications, email, calendar, AI

- Notifications are in-app only. Email providers are reserved in `.env.example` but not called; the UI never reports anything as emailed. Status links and invitation links are shown to copy.
- Interviews provide an `.ics` file; nothing is written to external calendars.
- No AI model is called. Resume assistance is rule-based keyword/date extraction from pasted text, labelled as such, and it never extracts protected characteristics.

## Authoritative shared records (R7)

Each important entity has one source of truth. Employer and candidate screens are **filtered views** of that record — not separate copies. Demo JSON and Supabase tables are storage adapters for the same domain shapes.

Full catalogue (SoT table, mutators, transitions, snapshots, screen map, propagation rules, competing-copy risks): **`docs/SOURCE_OF_TRUTH.md`**. Navigation constants (docs-as-code only): **`src/lib/domain/source-of-truth.ts`**.

Highlights:

- **Identities stay distinct.** `User` / `profiles`, `OrgMember`, `Candidate`, and `Employee` link explicitly; employment never grants employer-app access by itself.
- **Accepted offer revision and finalised pay are historical.** Later edits create new revisions, corrections, or recalculation of *open* pay runs — never silent rewrites of accepted terms or finalised payroll.
- **Planned ≠ punched ≠ payable.** Schedule assignments, `attendance_events`, and approved `timesheets` are separate; payable-time helpers converge on one open timesheet per assignment.
- **Propagation** (accepted terms → employment draft; readiness → schedule/payroll eligibility; approved leave → availability/shifts; published roster → workers; payable change → review/recalc; resolved requests leave queues; ended employment → revoke active access, keep history) is spelled out in the SoT doc.

## Trade-offs

| Decision                                          | Why                                                                    | Cost                                                                                                      |
| ------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Build every feature on a local demo adapter first | Usable end-to-end without credentials; real behaviour instead of mocks | Not deployable to multi-instance hosting until the Supabase adapter exists                                |
| Deterministic rules instead of ML/LLM scoring     | Explainable, testable, auditable; no hidden signals                    | Less tolerant of messy free text; relies on structured questions and clarifications                       |
| On-demand matching with per-job cache             | Fast enough for thousands of applications, always consistent           | Very large jobs (≫10k) would need background workers and persisted results (`match_results` table exists) |
| Text IDs mirroring the demo store in SQL          | Seed and fixtures port directly                                        | Slightly larger indexes than uuid/bigint                                                                  |
| Mock billing only in demo mode                    | Lets the gating be demonstrated end to end                             | Must be clearly labelled (it is) and is impossible outside demo mode                                      |

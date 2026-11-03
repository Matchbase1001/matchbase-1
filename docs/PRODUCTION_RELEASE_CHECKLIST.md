# Production release checklist

Evidence log for Matchbase Workplace / payroll production readiness.  
**Do not mark the product production-ready while any Critical gate is open.**

Last updated: 2026-11-03 (completion lead pass at `c01addb`+).

## Classification legend

| Bucket | Meaning |
| --- | --- |
| **A — Implemented & verified (demo/unit)** | Code complete; unit/integration tests pass in demo or sandbox. |
| **B — Implemented & sandbox-tested, awaiting credentials** | Adapters/UI complete; need production env secrets to activate. |
| **C — Implemented, awaiting independent payroll verification** | Engine/fixtures exist; live wages blocked until reviewer sign-off. |
| **D — Unfinished coding** | Still requires engineering (not a credential excuse). |

---

## Requirement checklist (this pass)

| # | Requirement | Implementation | Regression | E2E / evidence | External deps |
| --- | --- | --- | --- | --- | --- |
| 1 | Renew approval when payable hours change | `payable-time.ts` fingerprints inputs; `approval_revoked` + draft invalidation; reserved/finalised guarded | `tests/unit/payable-time.test.ts` | Demo clock + approve + extend hours | — |
| 1b | Exact-match draft + clock evidence | Draft roster row promotes to `submitted` (not stuck on `unchanged_evidence`) | `payable-time.test.ts` exact-match case | Clock onto planned draft | — |
| 2 | Clock-out retries complete timesheet | `ensureClockOutTimesheet` on first write + idempotent resume | `workforce-repo-attendance.test.ts` clock-out retry | Interrupted sync + retry | — |
| 2b | Retry targets original session | `completedSessionForClockOutEvent` / `completedIntervalForClockOutEvent` | `attendance.test.ts` | Older out after newer shift | — |
| 2c | Missing filter + corrections | Timesheets Missing uses exceptions; corrections via WorkforceRepo (demo + supabase); migration `20261104000005` | `attendance-corrections-repo`, attendance exceptions | Missing filter | Apply migration 0005 |
| 3 | Production auth/storage coherence | Login uses Supabase Auth (no demo); attendance + employee portal reads via `listEmploymentsForUser` / repo / `loadOrganisationBrief`; demo guard kept | `workplace-production-reads`, `demo-store-guard`, RLS | Needs supabase env for full prod e2e | Supabase URL/anon/service |
| 4 | Period-correct salary | `salary-period.ts` + calc `salaried_period`; action uses calculator | `salary-period.test.ts`, payroll-salaried | Pay-run prepare with salaried staff | Pack sign-off (C) |
| 5 | Secure scheduled offboarding | Repo jobs + claim RPC; `jobs/offboarding-runner.ts`; `POST /api/internal/offboarding/run`; action `processDueOffboardingJobs` refuses | `offboarding.test.ts` (auth, early, cancel, concurrent) | Cron with `OFFBOARDING_JOB_SECRET` | Job secret / cron |
| 5b | Offboarding worker recovery | `getJobsWorkforceRepo()` service-role only; `executionProgress` step resume; 5m lease + recover stuck `running`; migration `20261104000004_offboarding_worker_recovery.sql` | `offboarding-runner.test.ts` (22 with offboarding.test) | Partial fail then retry without browser cookies | Apply migration; cron secret |
| 6 | Payroll dependency classification | `docs/PAYROLL_DEPENDENCIES.md` | — | — | Provider credentials (B), validation (C) |
| 7 | UX journeys | Preserve nav; hydration fixes on shell | Manual browser | Demo employer/employee journeys | — |
| 8 | Verification / handoff | Suite + typecheck + docs | See below | Screenshots when browser run | — |

---

## Defect remediation (prior + this pass)

| ID | Defect | Evidence | Status |
| --- | --- | --- | --- |
| A–H | Migration users→profiles, repo wire, domain align, offline sync, duplicate payable, salaried inclusion, offboarding revoke, RLS | Prior pass at `f3291fe` | **A — Pass** (demo) |
| 1 | Approved timesheet kept approval after hours change | `mergeAttendanceOntoTimesheet` → `approval_revoked` | **A — Pass** |
| 2 | Clock-out retry skipped timesheet | Idempotent resume completes timesheet | **A — Pass** |
| 3 | Mixed demo/prod reads | Login + attendance lookup + portal core reads migrated; corrections/messaging/signup/shifts self-read still D | **A partial / D** |
| 4 | Weekly salary used for any period | Period calculator | **A — Pass** (supported freqs) |
| 5 | Unprotected `processDueOffboardingJobs` + demo-only jobs | Protected runner + API; durable repo jobs | **A — Pass** (demo claim; supabase RPC) |
| 6 | Payroll deps unclear | `PAYROLL_DEPENDENCIES.md` | **Documented** |

---

## Critical gates

| Gate | Evidence | Bucket | Status |
| --- | --- | --- | --- |
| Durable storage without silent demo fallback | `getWorkforceRepo`, demo store `forbidden` under supabase | A / D | **Partial** — guard enforced; not all pages/actions on repo |
| Production auth bridge | `getSessionUser` → Supabase Auth when mode=supabase | A / B | **Implemented**; needs live supabase project |
| Attendance + offline recovery | attendance actions + offline queue | A | Pass (demo) |
| Payable-time integrity on change | approval revoke + reserved/finalised | A | Pass |
| Scheduled access revocation | internal API + claim + idempotent terminate | A / B | Pass demo; cron secret required in prod |
| Native calc + provisional packs | rule-packs + validation docs | C | Live blocked |
| Sandbox payment + STP/super | sandbox adapters | B | Sandbox only |
| Tenant RLS | `tests/integration/supabase-rls.test.ts` | A | Pass |
| No live money / STP in tests | Sandbox flags | A | Pass |

**Not production-ready** while: production auth/storage cutover incomplete for all surfaces, payable integrity must stay green, scheduled revocation must be cron-wired, and payroll verification (C) remains open.

---

## Exact remaining dependencies

### Credentials / configuration (Bucket B)

1. `APP_DATA_MODE=supabase` + URL + anon + service role  
2. Live Supabase Auth users/orgs seeded for Workplace  
3. `OFFBOARDING_JOB_SECRET` (or `CRON_SECRET`) + scheduler hitting `/api/internal/offboarding/run`  
4. `EMAIL_*` for invitation delivery  
5. Live payment / STP SSP / super clearing-house credentials  

### Independent verification (Bucket C)

1. Fair Work / payroll specialist sign-off (`docs/payroll-validation/`)  
2. Promote packs from `pending_review`  
3. Real PAYG schedules replacing synthetic withholding  
4. Encrypted TFN/bank vault before live sensitive capture  

### Remaining engineering (Bucket D)

1. Messaging / team chat, swaps, extra-hours, offers/contracts, payslips/onboarding portal adapters  
2. Signup / OAuth account creation still demo-bound (login migrated)  
3. Playwright e2e against supabase mode (+ live RLS for shift self-read / corrections)  
4. Supported `salary_and_overtime` or keep hard-reject  
5. Scheduling depth, hiring handoff, coordination UX (tracker / What changes? remain; Question link shipped)  
6. Correction notifications under supabase (audit/notify still demo-gated)  
7. Wire Access & permissions UI to `describeEffectiveAccess` plain-language preview  
8. Apply migration `20261104000006_role_permission_allowlists.sql` — **owners must review access reductions** for recruiters/HMs/workplace managers (custom sets unchanged)  
7. Authoritative shared records (R7): keep adapters/UI on the single SoT per entity — see `docs/SOURCE_OF_TRUTH.md` and competing-copy risks listed there (availability mirror, offer→rate seed, weekly timesheet grid vs attendance, query paths still on `db()`)

---

## How to enable supabase mode

1. Apply all migrations including `20261104000001_domain_alignment.sql`, `20261104000002_scheduled_jobs_ops.sql`, `20261104000003_notification_kinds_workplace.sql`, `20261104000004_offboarding_worker_recovery.sql`, `20261104000005_attendance_corrections_domain_and_shift_self_read.sql`.  
2. Set env vars; boot fails closed if incomplete.  
3. Prefer `getWorkforceRepo()` / `loadOrgWorkforce()` for workforce reads.  
4. Schedule: `POST /api/internal/offboarding/run` with `Authorization: Bearer $OFFBOARDING_JOB_SECRET`.

See `docs/ARCHITECTURE.md` and `docs/PAYROLL_DEPENDENCIES.md`.

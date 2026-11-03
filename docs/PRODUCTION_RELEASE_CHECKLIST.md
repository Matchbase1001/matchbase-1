# Production release checklist

Evidence log for Matchbase Workplace / payroll production readiness.  
**Do not mark the product production-ready while any Critical gate is open.**

Last updated: 2026-11-04 (What changes? leave/terms/offboarding UI wiring).

## Classification legend

| Bucket | Meaning |
| --- | --- |
| **A — Implemented & verified** | Behaviour complete; automated and/or browser evidence for that behaviour. |
| **B — Implemented & sandbox-tested, awaiting configuration** | Real provider/contract code exists; needs env credentials/scheduler to activate. **Not** for unfinished adapters. |
| **C — Implemented, awaiting independent validation** | Engineering complete; specialist/legal/security sign-off still required. |
| **D — Unfinished engineering** | Missing product code (UI, adapters, vault, journeys). **Never** label D work as “awaiting credentials.” |

**Corrections:** Hiring/team messaging adapters = **A partial** (repo + migration `0009`; attachments/notify/realtime remain gaps — not “awaiting credentials”). Signup/OAuth = **D**. Swaps/extra hours = **A**. Access-review UI = **A (demo)** / supabase resolve **B**. Sensitive-data vault engineering = **A (unit)** with live capture still gated (**D**); production KMS = **B**; independent vault security review = **C** only after KMS is real — see `docs/SENSITIVE_DATA_VAULT.md`. Remaining `db()` journeys = **D** (`docs/PRODUCTION_ADAPTER_INVENTORY.md`).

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
6. Vault production KMS (`VAULT_KEK_PROVIDER=aws_kms` + key id + IAM) — env KEK is test-only

### Independent verification (Bucket C)

1. Fair Work / payroll specialist sign-off (`docs/payroll-validation/`)  
2. Promote packs from `pending_review`  
3. Real PAYG schedules replacing synthetic withholding  
4. *(After vault engineering)* Independent security/privacy review of encrypted TFN/bank vault  

### Remaining engineering (Bucket D)

1. Messaging **A partial**: `getMessagingRepo()` + migration `0009` (not live-applied); still D for Supabase Storage attachments, supabase notify side-effects, clarifications/invitations on messages page; **no realtime** (refresh/poll only) — browser e2e still open  

2. Signup / OAuth account creation still demo-bound (login migrated)  
3. Playwright / browser e2e (messaging journeys, access review, supabase mode)  
4. Supported `salary_and_overtime` or keep hard-reject  
5. Shared request tracker + roster/leave/terms/offboarding What changes? UI wired with fingerprint revalidation; swaps/extra-hours source records **A** via repo; **What changes? pay-run / notification feeds under supabase still D**; notify/audit on swap decide still demo-gated
6. Record-linked enquiry card/recipient done (demo); supabase enquiry adapter still D  
7. Sensitive-data vault: schema/API/masks/audit shipped (unit) + migration `0011` (not applied live); live UI capture still gated (**D**); KMS + retention jobs = **B**; independent review = **C** after KMS — see `docs/SENSITIVE_DATA_VAULT.md`  
8. Production adapters per `docs/PRODUCTION_ADAPTER_INVENTORY.md` (hiring, team, messaging, payslips, …) — swaps/extra hours **A**  
9. Access-review Supabase list/reconcile/resolve adapters shipped + migration `0010`; custom permission-set CRUD still demo; live apply/RLS exercise = B  
Apply through `20261104000010_access_review_resolution_columns.sql` (after 0007–0009).
10. Authoritative shared records competing-copy risks — `docs/SOURCE_OF_TRUTH.md`  

### Automated evidence (latest local)

- Unit suite: **604** passing (`vitest run`, 2026-11-04)  
- Typecheck: clean (`tsc --noEmit`)  
- Access-review supabase adapters + migration `0010` (resolution columns; FK `resolved_by uuid`)  
- Messaging `getMessagingRepo()` + migration `0009` (A partial; no realtime claim)

### Access migration (required ops)

Apply `20261104000006`, `20261104000007_permission_set_reconciliation_and_payroll_presets.sql`, and `20261104000010_access_review_resolution_columns.sql` (0008 swaps/extra hours, 0009 messaging persistence are separate).  
**0006 alone does not correct saved permission sets.** 0007 reconciles untouched historical built-ins, queues ambiguous customisations for owner review, and creates payroll operator/approver/desk presets. 0010 adds resolution audit columns (`resolved_by`, note, alternative set, fingerprint) and reassign/dismiss statuses. Demo: `ensureBuiltInSets` / `runAccessReconciliation`. Supabase: same actions via `src/server/db/access-review.ts`.

---

## How to enable supabase mode

1. Apply all migrations through `20261104000007_permission_set_reconciliation_and_payroll_presets.sql` (includes 0004–0006).  
2. Set env vars; boot fails closed if incomplete.  
3. Prefer `getWorkforceRepo()` / `loadOrgWorkforce()` for workforce reads.  
4. Schedule: `POST /api/internal/offboarding/run` with `Authorization: Bearer $OFFBOARDING_JOB_SECRET`.

See `docs/ARCHITECTURE.md` and `docs/PAYROLL_DEPENDENCIES.md`.

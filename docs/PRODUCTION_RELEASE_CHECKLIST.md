# Production release checklist

Evidence log for Matchbase Workplace / payroll production readiness.  
**Do not mark the product production-ready while any Critical gate is open.**

Last updated: 2026-11-03 (defect remediation pass).

## Classification legend

| Bucket | Meaning |
| --- | --- |
| **A — Implemented & verified (demo/unit)** | Code complete; unit/integration tests pass in demo or sandbox. |
| **B — Implemented & sandbox-tested, awaiting credentials** | Adapters/UI complete; need production env secrets to activate. |
| **C — Implemented, awaiting independent payroll verification** | Engine/fixtures exist; live wages blocked until reviewer sign-off. |
| **D — Unfinished coding** | Still requires engineering (not a credential excuse). |

---

## Defect remediation (this pass)

| ID | Defect | Evidence | Status |
| --- | --- | --- | --- |
| A | Migration referenced `public.users` | Fixed `20261026000001_organisation_claims_publish_gate.sql` → `profiles` uuid FKs | **A — Pass** |
| B | `getWorkforceRepo` unused in app | Attendance, offboarding revoke, pay-run eligibility now call repo | **A partial / D** — schedule-ops & many workforce mutations still use `wf()` |
| C | Domain/DB mismatch | `20261104000001_domain_alignment.sql` timesheet/attendance/offboarding/pay_arrangement | **A — Pass** (migration + adapter columns) |
| D | Offline `syncing` stranded | `recoverInterruptedOps` + opsNeedingSync includes syncing; logout keeps unsynced | **A — Pass** |
| E | Duplicate payable time | `payable-time.ts` + clock-out merges onto open roster timesheet | **A — Pass** |
| F | Salaried omitted from pay run | Explicit `payArrangement`; createSyntheticPayRun includes salaried without sheets | **A — Pass** |
| G | Offboarding membership not revoked | `revokeOrgMembership` via repo; scheduled jobs + `processDueOffboardingJobs` | **A — Pass** (demo job runner) |
| H | Integration suite skipped / typecheck | RLS 25 passing; stale profile-preview types cleaned; `tsc` clean | **A — Pass** |

**Suite:** 57 files, **437 passed**. Typecheck: pass. Lint: pre-existing errors remain (not introduced as gates).

---

## Critical gates

| Gate | Evidence | Bucket | Status |
| --- | --- | --- | --- |
| Durable storage selectable without silent demo fallback | `getWorkforceRepo()`, `APP_DATA_MODE`, migration alignment | A / D | **Partial** — critical paths wired; remaining actions still `wf()` |
| Demo isolated from production writes | Supabase failures throw `StorageError` | A | Pass |
| Attendance clock/break + offline recovery | attendance actions + offline queue tests | A | Pass (demo) |
| Schedule templates / bulk / swaps | Prior unit coverage | A | Pass (demo) |
| CSV / invitations / offboarding membership revoke | Offboarding tests + wizard retain exception | A / B (email) | Pass demo |
| Native calc + provisional packs | rule-packs + validation docs | C | Live blocked |
| Sandbox payment + STP/super | sandbox adapters | B | Sandbox pass |
| Tenant RLS | `tests/integration/supabase-rls.test.ts` (25) | A | **Pass** after claims + fixture verification fix |
| No live money / STP in tests | Sandbox flags | A | Pass |

---

## Exact remaining dependencies

### Credentials / configuration (Bucket B)

1. `APP_DATA_MODE=supabase` + URL + anon + service role  
2. Supabase Auth session bridge completing demo-cookie replacement for production users  
3. `EMAIL_*` for invitation delivery  
4. Live payment provider, STP SSP, super lodging, bank ABA acceptance  

### Independent verification (Bucket C)

1. Fair Work / payroll specialist sign-off (`docs/payroll-validation/SIGN_OFF_CHECKLIST.md`)  
2. Promote packs from `pending_review` in compliance register  
3. PAYG tables replacing synthetic withholding  
4. Encrypted TFN/bank vault before live sensitive capture  

### Remaining engineering (Bucket D)

1. Migrate remaining schedule/workforce/messaging actions fully onto `getWorkforceRepo()`  
2. Playwright e2e against supabase mode  
3. Cron/route for `processDueOffboardingJobs` in production (demo runner exists)  
4. Expand `listActiveEmployeesForPayroll` for mid-period terminations where required  

---

## Competitor scope

See `docs/WORKPLACE_COMPETITOR_BENCHMARK.md` — task-based comparison; deliberate non-goals listed.

## How to enable supabase mode

1. Apply all migrations including `20261104000001_domain_alignment.sql`.  
2. Set env vars; boot fails closed if incomplete.  
3. Prefer `getWorkforceRepo()` for workforce writes.

See `docs/ARCHITECTURE.md`.

# Production release checklist

Evidence log for Matchbase Workplace / payroll production readiness.  
**Do not mark the product production-ready while any Critical gate is open.**

Last updated: 2026-11-03.

## Classification legend

| Bucket | Meaning |
| --- | --- |
| **A — Implemented & verified (demo/unit)** | Code complete; unit/integration tests pass in demo or sandbox. |
| **B — Implemented & sandbox-tested, awaiting credentials** | Adapters/UI complete; need production env secrets to activate. |
| **C — Implemented, awaiting independent payroll verification** | Engine/fixtures exist; live wages blocked until reviewer sign-off. |
| **D — Unfinished coding** | Still requires engineering (not a credential excuse). |

---

## Critical gates

| Gate | Evidence | Bucket | Status |
| --- | --- | --- | --- |
| Durable storage selectable without silent demo fallback | `src/server/db/*`, `APP_DATA_MODE` in `src/config/env.ts`, `tests/unit/db-mode.test.ts`, migration `20261103000002_production_workforce_ops.sql` | A (factory) / D (full action migration) | **Partial** — repo factory + supabase impl exist; most mutations still call demo store until migrated |
| Demo isolated from production writes | Demo mode default; supabase failures throw `StorageError` | A | Pass |
| Attendance clock/break + offline queue | `src/server/actions/attendance.ts`, offline queue, `tests/unit/attendance*.test.ts` (22) | A | Pass (demo) |
| Schedule templates / bulk / swaps | `schedule-ops` actions + unit tests (13) | A | Pass (demo) |
| CSV import + invitations honesty + offboarding wizard | employee-import, invitation delivery, offboarding actions + 24 tests | A / B (live email) | Pass demo; email send needs `EMAIL_*` |
| Native calc + provisional packs | `src/lib/payroll/rule-packs/*`, `docs/payroll-validation/*` | C | Engine ready; **live blocked** |
| Sandbox payment + STP/super | `payroll-sandbox` actions + adapter tests | B | Sandbox pass; live credentials missing |
| Tenant RLS / auth for supabase mode | Existing PGlite RLS tests + new ops table policies | B | Needs configured Supabase project + Auth wiring completion |
| No live money / STP in tests | Sandbox flags `confirmSandbox: true`; compliance register blocked | A | Pass |

---

## Journey coverage (unit / demo)

| Journey | Coverage | Notes |
| --- | --- | --- |
| Import/invite → accept → onboard | Partial | CSV + invitations unit-tested; e2e browser not fully re-run in this pass |
| Template → draft → publish | Partial | Template apply creates drafts; publish uses existing roster publish |
| Swap → approve atomically | Unit | `shift-swap` tests |
| Clock → offline → sync no dup | Unit | attendance + offline queue |
| Correction → approve → payroll once | Partial | Correction + submitted timesheet path; pay-run still uses approved sheets |
| Pay change → recalc | Existing | Fingerprints / needs_recalculation preserved |
| Provisional calc → payslip | Unit | Fixtures provisional |
| Payment timeout → no double pay | Unit | sandbox reconcile |
| STP reject → correct → accept | Unit | sandbox only |
| Offboarding → futures → history | Unit | offboarding execute |
| Cross-org / permission boundaries | Partial | Prior trust-foundations + RLS suite |

Unit suite at handoff: **52 files, 390 passed**.

---

## Exact remaining dependencies

### Credentials / configuration (Bucket B)

1. `APP_DATA_MODE=supabase`
2. `NEXT_PUBLIC_SUPABASE_URL`
3. `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. `SUPABASE_SERVICE_ROLE_KEY`
5. Supabase Auth enabled and session bridge fully replacing demo cookies for production users
6. `EMAIL_PROVIDER` + `EMAIL_API_KEY` for real invitation delivery (otherwise `deliveryStatus=not_configured`)
7. Live payment provider credentials (not sandbox)
8. ATO STP Sending Service Provider credentials + test env
9. Superannuation lodging / Payday Super pathway credentials
10. Per-bank ABA acceptance evidence

### Independent verification (Bucket C)

1. Fair Work / payroll specialist sign-off for `au_retail_provisional_v1` and `au_hospitality_provisional_v1` (see `docs/payroll-validation/SIGN_OFF_CHECKLIST.md`)
2. Pack status promotion to `reviewed` recorded in `docs/PAYROLL_COMPLIANCE_REGISTER.md`
3. PAYG withholding tables replacing flat synthetic bps for live channel
4. Privacy/TFN encrypted storage + OAIC retention rules for live sensitive capture

### Remaining engineering (Bucket D)

1. Migrate remaining server actions/queries from direct `db()` usage onto `getWorkforceRepo()` / supabase repos
2. End-to-end Playwright journeys against supabase mode
3. Production encrypted vault for TFN/bank before enabling live sensitive-data collection UI
4. Background job runner for effective-dated offboarding when `effectiveEndDate` is in the future (execute-now path exists)

---

## How to enable supabase mode (local/staging)

1. Apply all migrations under `supabase/migrations/` (including `20261103000002_production_workforce_ops.sql`).
2. Set the four env vars listed above.
3. Restart the app — boot fails closed if credentials are incomplete (no demo fallback).
4. Use `getWorkforceRepo()` for new workforce reads/writes.

See `docs/ARCHITECTURE.md` Data adapters section.

# Implementation roadmap

Baseline inspected: `afe0eb0b310e15e0ad44939883fc5f22c63c9992` (`timesheet update 0511`) on `main`, plus the uncommitted Stage A edits in this working tree. The earlier audit commit `8775cc1` is an ancestor lead only. Nothing in that audit was treated as still true without rechecking.

The Phase 1–3 supplement is dispositioned in `docs/MAJOR_UPDATE_SCOPE.md`. Cover ranking is now internal-first: existing staff are exhausted before external candidates. That policy is unit-tested. The rest of Phases 1–3 are partial, missing, or externally blocked, and are not claimed complete.

Status values: `not started`, `in progress`, `implemented locally`, `verified in staging`, `externally blocked`.

`implemented locally` is not production verification. No staging database, live email, payroll provider, or webhook was exercised in this pass.

## Stage A — cover accounting, types, honest labels, inventory

| Requirement | Workflow | Current verified behaviour | Tasks | Dependencies | Acceptance | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Cover plan must not recount people already on the shift | Staffing shortage → internal cover | Confirmed and accepted assignments reduce canonical shortage. Proposed assignments consume that person's extra capacity but do not reduce confirmed shortage. Withdrawn, declined, and cancelled assignments do neither. A partial assignment can still extend. Approval recomputes the plan and refuses a stale shift revision. Retries do not insert a second proposal for the same interval. | Done in `planner.ts`, `coverage.ts`, `getCoverPlan`, `approveCoverPlan` | Demo store for the action tests. Supabase approval path still uses `wf()` | Claimed reduction reconciles with `computeCoverage` | `tests/unit/cover-baseline.test.ts` and the baseline case in `tests/unit/workforce-diagnostics.test.ts` passed | implemented locally |
| Schedule drag hover is typed | Roster edit | `Hover \| null` is an explicit state. `tsc --noEmit` exits 0 | Done | None | No remaining errors in `schedule-week-grid.tsx` | `npx tsc --noEmit` exit 0 on 2026-11-05 | implemented locally |
| Labour cost and shortage labels | Schedule | Missing rates show `Incomplete`, not `$0.00`. Banner separates confirmed shortage from proposed-only hours. Cover plan copy says potential cover | Done on the roster page and cover panel | None | Browser text matches those labels | Roster week of 2026-11-02 showed `Known labour cost` / `Incomplete` / `Missing 2 hourly rates · 24h not costed` and a confirmed-shortage banner | implemented locally |
| Interview copy while calendar sync is off | Interviews | Confirmed interviews are labelled `Interview scheduled`. Page already says calendar sync is not connected | Label change only | A real calendar provider is not selected | Copy does not imply an external calendar event | Code review of `src/app/employer/interviews/page.tsx`. Not rechecked in the browser this pass | implemented locally |

## Stage B — durable core journey

| Requirement | Workflow | Current verified behaviour | Tasks | Dependencies | Acceptance | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Persistent reads and writes for the core journey | Hiring through payroll handoff | Repositories exist for hiring, workforce, messaging, and notifications. Many actions still call `wf()` / `db()` / `commit()`, which throw in Supabase mode. See `docs/PRODUCTION_ADAPTER_INVENTORY.md` | Move remaining journey writes onto the repos and transactions. Do not start this by bypassing the demo-store guard | Supabase project and migrations applied in a non-production project | Journey survives restart, retries, and cross-org denial | Not run against Supabase | not started |
| Employee portal parity | My work | Supabase branch still omits some offer, contract, onboarding, and pay records. Demo page is richer | Replace incomplete production branches with authorized queries and explicit empty vs failed vs denied states | Same database | An employee sees their own records. Another org cannot | Not re-verified this pass | not started |
| Private file storage | Documents and message attachments | Local/demo upload paths remain. Vault capture is gated | Authorized upload/download, signed access, retention | Storage bucket and KMS decision | Failed uploads and cross-tenant reads are denied | Not run | not started |
| Notification delivery | Invitations, stage changes, roster | Durable outbox adapters exist. Delivery is still `blocked_no_provider` / unwired email | Provider interface, idempotency, retry, cancellation | Production email provider choice and credentials | Tests for success, failure, duplicates, cancellation, bad callbacks. Live send stays unverified until an authorized recipient | Not implemented this pass | not started |
| Payroll export without false payment claims | Approved hours → handoff | Synthetic calculator, sandbox ABA/STP/super, explicit blocks on live ABA | Provider-neutral approved-hours export, mappings, duplicate prevention | Provider choice for a live adapter. Do not treat synthetic PAYG as production tax | A batch can be prepared, exported, and traced. Finalising a run does not mark wages paid | Not implemented this pass | not started |
| Operational workers | Offboarding and notifications | Offboarding runner exists with a job secret. Not re-tested here | Confirm lease, retry, and log redaction | `OFFBOARDING_JOB_SECRET` or `CRON_SECRET` in the target environment | Idempotent claim and no document contents in logs | Not run | not started |

## Stage C — transparency, mobile, saved jobs, entitlements

| Requirement | Workflow | Current verified behaviour | Tasks | Dependencies | Acceptance | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Application progress and employer review queues | Hiring | Existing stage tracking remains. Overdue queues, last meaningful update, and bulk closure were not added | Extend the current application model | Notification delivery from Stage B for stage emails | Withdrawn applications stay withdrawn. Queues show neglected applications | Not started | not started |
| Saved jobs and alerts | Job search | Not present as a durable per-user watchlist | New persistence, preferences, dedupe, closed-job handling | Stage B notifications | Alerts respect opt-out and do not repeat closed jobs | Not started | not started |
| Navigation and mobile task checks | All products | Product switch and schedule drag exist. Mobile apply, clarification, clock-out, and pay-question flows were not re-walked | Permission-based nav and the five mobile tasks | Browser pass | No horizontal overflow. Focus returns correctly | Not run this pass | not started |
| Product entitlements | Billing | `enabledProducts` defaults both products on. Stripe price-to-entitlement mapping is unresolved | Durable entitlements and verified webhooks once price IDs exist | Stripe price IDs and a migration policy for current customers | Cancellation and conflicting webhooks are tested. Do not invent prices | Externally blocked on commercial price IDs. Mechanism not started | externally blocked |

## Stage D — calendar, pay reconciliation, Work Passport, costing

| Requirement | Workflow | Current verified behaviour | Tasks | Dependencies | Acceptance | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Worker-owned combined calendar | Multi-job worker | Employment shifts and interviews are separate. No private combined calendar | Build after Stage B identity and time rules are durable | Optional external calendar provider | Employers see only their own relationship | Not started | not started |
| Pay reconciliation | Worker and payroll user | Planned-versus-actual and enquiries exist in part. No trace through export and payslip | Extend existing enquiry records. Never rewrite finalised history | Payroll export from Stage B | A discrepancy explains itself from underlying records | Not started | not started |
| Verified Work Passport | Eligibility | Qualifications can be stored. Upload is not verification | Issuer, expiry, sharing, revocation | Issuer or attester model | Revocation changes eligibility. Upload is not labelled verified | Not started | not started |
| Workforce costing and forecasting | Schedule cost | Known-rate subtotal is labelled incomplete when rates are missing. No forecast model | Instrumentation first. No fictional forecast | Reviewed rates or a provider costing capability | Missing inputs stay visible. Forecasts stay unpublished until backtested | Label only. Forecasting not started | not started |

## Award confirmation, breaks, and rates

Checked locally on 2026-11-05. Not verified in staging. The Fair Work Commission pay database is not connected.

| Requirement | Current behaviour | Remaining | Acceptance already met | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| Award is confirmed, not inferred | A job title or industry label does not select MA000004. Unknown coverage stays unresolved. Enterprise agreements, shiftwork, apprentices, trainees, and juniors do not receive the ordinary retail break table or a guessed wage | Search by duties, source links, and a review queue for more awards | Store manager without a confirmation gets no retail breaks | `tests/unit/award-breaks.test.ts` | implemented locally |
| Official rate ingestion | Import rows are validated. A repeated event id does not insert twice. `imported` rows are not live wages. No API client is labelled live | Registered MAPD credential, scheduled sync, and admin notification when a real feed exists | Malformed rows are rejected and do not replace the catalogue | `tests/unit/pay-rate.test.ts` | implemented locally as an import path, not a live integration |
| Automatic break plan | Confirmed ordinary MA000004 uses clause 16 Table 3. A required break that cannot be placed returns no breaks and `complete: false`. Creating that shift is refused | Employee schedule, attendance, and timesheet screens still need the same summary | Paid and unpaid minutes match the table for 4, 5, 6, 8, and 10 hour shifts | `tests/unit/award-breaks.test.ts` | implemented locally for shift create |
| Actual breaks | Planned unpaid meals are not copied onto the roster timesheet. `reconcileBreaks` deducts only recorded or attested unpaid time, once | Attendance UI for missed, interrupted, and manager-reviewed breaks | A planned meal alone deducts 0 minutes. A paid rest is not converted to unpaid | `tests/unit/pay-rate.test.ts` | implemented locally for the deduction rule |
| Rate selection and promotions | Casual loading is applied once. An above-award agreed rate is kept. A future classification change does not affect an earlier date. Duplicate keys do not add a second change. Higher duties stay unresolved | Offer, labour-cost, and payroll export do not yet call `rateOnDate`. No official minimum is stored | 2000 cents plus 25% casual loading resolves to 2500, not 3125 | `tests/unit/pay-rate.test.ts` | implemented locally |
| Employer confirmation UI | Team member employment tab can save a confirmation and a classification change. Cross-organisation writes are rejected | Employee notification of the change. Browser pass of the form | Server checks organisation and permissions | Code in `src/server/actions/instrument.ts`. Browser pass not recorded yet | implemented locally |

## Continuation

1. Do not reset this working tree.
2. The Fair Work pay database still needs a real credential before any rate is called official. Do not fill the catalogue with a guessed current rate.
3. `getCoverPlan` and `approveCoverPlan` still use `wf()`. Move that path onto `getWorkforceRepo()` before calling the major update durable.
4. Wire `rateOnDate` and `reconcileBreaks` into timesheet approval and payroll export so the screens cannot diverge.
5. Do not mark a row `verified in staging` until the command, environment, and result are written into `docs/PRODUCTION_READINESS.md`.

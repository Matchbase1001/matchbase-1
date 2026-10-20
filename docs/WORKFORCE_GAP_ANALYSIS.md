# Workforce gap analysis

Baseline: branch `main` @ `fd08278` (fetched 2026-10-20), working tree clean before this work.
Baseline checks (2026-10-20, this machine): `npm run lint` pass · `npx next typegen` + `npm run typecheck` pass · `npm test` 204/204 pass (20 files). `npm run build` / `test:e2e` results recorded in `WORKFORCE_IMPLEMENTATION.md` per phase.

Legend: **Present** = reuse as-is · **Partial** = exists but insufficient for the workforce/payroll outcome · **Missing** = build new.

| Capability | Class | Evidence / notes |
|---|---|---|
| Jobs, publishing, wizard, plan limits, business verification gate | Present | `src/server/actions/jobs.ts`, `src/lib/jobs/`, `src/components/jobs/`; publish blocked for unverified business (`canPublishPublicly`) |
| Applications, pipeline, notes, shortlists, interviews, feedback | Present | `src/server/actions/applications.ts`, `interviews.ts`; `offer`/`hired` are **stage labels only** |
| Structured offers, revisions, accept/decline, expiry | Missing | No offer entity; stage move ≠ offer (see `pipeline_stage` usage) |
| Contract templates/versions, signing evidence, executed copies | Missing | No contract/signature types, hash, or private contract storage flow |
| Marketplace opt-in, pause, hidden orgs, anonymised previews, invitations | Present | `src/server/queries/marketplace.ts`, `src/server/actions/marketplace.ts` |
| Weekly availability, preferences, `coversSlot()` | Partial | `src/lib/domain/time.ts` — 75%-overlap rule is recruitment-lenient; **must not** be reused for dated operational coverage. Exceptions are `{date, note}` only (`WeeklyAvailability.exceptions`) |
| Strict dated coverage (instants, IANA tz, half-open, DST) | Missing | New `src/lib/workforce/` |
| Skills, licences, freshness, two-way fit, clarifications | Present (recruitment) | `src/lib/matching/`, `src/lib/domain/skill-match.ts`, `freshness.ts`, `src/lib/fairness/` |
| Date-specific candidate matching (full/partial/unavailable/needs-confirmation) | Missing | Built on strict dated coverage; recruitment scorer unchanged |
| Employees / employment records | Missing | `OrgMember` (`src/lib/domain/types.ts`) is app access, **not** employment. No employee entity |
| Roster demand, dated shifts, breaks, publish revisions | Missing | `Job.positions` is advertised headcount, not dated demand |
| Coverage gaps, internal coverage attempts | Missing | New domain + services |
| Recruitment requests (draft→approved→recruiting→filled) linked to gaps/jobs | Missing | General job creation keeps working independently |
| Onboarding tasks/evidence, employee self-service, claim path | Missing | Candidate profile is not onboarding; no employee area |
| Sensitive payroll data (TFN/bank/super) protection | Missing | Demo store is **plaintext JSON** (`.data/demo-state.json`) — live sensitive submissions must be rejected server-side until encrypted production storage exists |
| Native payroll: rule packs, pay runs, ledgers, payslips | Missing | Stripe (`src/server/services/billing.ts`) is subscription billing, **not** payroll. No payroll engine exists |
| Timesheets (actuals, revisions, approvals, pay-run consumption) | Missing | Interviews/availability are not timesheets |
| ABA export, STP/super reporting | Missing | No bank file code; STP/super must stay blocked/unconfigured (no third-party payroll provider) |
| Permissions: roster/requests/offers/payroll separation | Partial | `src/lib/access/permissions.ts` + SQL mirror `app.role_permissions()` — extended together in this work |
| Site-level (workplace) workforce policy | Partial | `Organisation.workplaces`, member `locations` (city-based job access) exist; roster uses workplace IDs explicitly |
| Notifications / audit | Present (in-app) | `src/server/services/audit.ts` (`audit`, `notify`); email not delivered and never claimed sent. Outbox model added for workforce events |
| Production runtime (Supabase Auth/data/storage) | Partial / blocked | Migrations + RLS tests exist; `APP_DATA_MODE=supabase` still fails fast by design until runtime parity. **Guard not removed by this work** |
| Passcode sensitive-area unlock | Present | `src/server/actions/passcode.ts`; reused for payroll/ABA areas |

## Hard constraints carried into design
- Demo calculations, synthetic rule packs, synthetic signing and ABA test files are **labelled synthetic** and cannot be used for live payment/reporting.
- No TFN/bank/identity/super values are stored in the demo store, candidate records, logs, or client payloads. Payroll profiles store only masked/status fields in demo mode.
- `hired` stage never activates employment; activation is an explicit transition.
- Unknown availability/qualification/rule compliance shows as **unverified/needs confirmation**, never eligible.

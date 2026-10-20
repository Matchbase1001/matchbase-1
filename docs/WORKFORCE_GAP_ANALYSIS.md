# Workforce gap analysis

Updated: `main` @ `b2835c2` + consolidated-brief session (2026-10-20; see implementation doc session log). Earlier baseline: branch `main` @ `fd08278` (fetched 2026-10-20), working tree clean before this work.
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
| Strict dated coverage (instants, IANA tz, half-open, DST) | Present (fixed) | `src/lib/workforce/coverage.ts` returns exact merged intersections, availability-tz day splitting at true midnights, confirmation precedence/expiry; proposals never count as coverage |
| Skills, licences, freshness, two-way fit, clarifications | Present (recruitment) | `src/lib/matching/`, `src/lib/domain/skill-match.ts`, `freshness.ts`, `src/lib/fairness/` |
| Date-specific candidate matching (full/partial/unavailable/needs-confirmation) | Missing | Built on strict dated coverage; recruitment scorer unchanged |
| Employees / employment records | Missing | `OrgMember` (`src/lib/domain/types.ts`) is app access, **not** employment. No employee entity |
| Roster demand, dated shifts, breaks, publish revisions | Missing | `Job.positions` is advertised headcount, not dated demand |
| Coverage gaps, internal coverage attempts | Missing | New domain + services |
| Recruitment requests (draft→approved→recruiting→filled) linked to gaps/jobs | Missing | General job creation keeps working independently |
| Onboarding tasks/evidence, employee self-service, claim path | Missing | Candidate profile is not onboarding; no employee area |
| Sensitive payroll data (TFN/bank/super) protection | Missing | Demo store is **plaintext JSON** (`.data/demo-state.json`) — live sensitive submissions must be rejected server-side until encrypted production storage exists |
| Native payroll: rule packs, pay runs, ledgers, payslips | Partial | Synthetic fixture adapter only (`src/lib/payroll/calc.ts`); pay runs now select schedule/period/payday, reserve (not consume) inputs, release on cancel/recalculate, consume only at finalise, and refuse stale inputs. No reviewed rule pack or live calculation exists |
| Timesheets (actuals, revisions, approvals, pay-run consumption) | Partial | Org-scoped creation with dedicated `timesheets:create` permission, Zod validation, real break intervals, unrostered review flag; clock-in/out state machine and offline queue still missing |
| ABA export, STP/super reporting | Partial / blocked | ABA generator fixed (self-balancing totals + independent parser + fixtures); live download blocked — no bank acceptance. STP/Payday Super not implemented; no third-party payroll provider |
| "Fill these hours" cover planner | Present (hypothesis) | `src/lib/workforce/planner.ts` + roster panel; greedy heuristic disclosed as not globally optimal; differentiation vs Tanda/Employment Hero **not yet validated** in current AU demos |
| Employee context (multi-employer) | Partial | `src/server/auth/employee.ts` explicit selection; per-employment time/pay scoping enforced in actions; full employee Today/Work/Pay surfaces still growing |
| Permissions: roster/requests/offers/payroll separation | Partial | `src/lib/access/permissions.ts` + SQL mirror `app.role_permissions()` — extended together in this work |
| Site-level (workplace) workforce policy | Partial | `Organisation.workplaces`, member `locations` (city-based job access) exist; roster uses workplace IDs explicitly |
| Notifications / audit | Present (in-app) | `src/server/services/audit.ts` (`audit`, `notify`); email not delivered and never claimed sent. Outbox model added for workforce events |
| Production runtime (Supabase Auth/data/storage) | Partial / blocked | Migrations + RLS tests exist; `APP_DATA_MODE=supabase` still fails fast by design until runtime parity. **Guard not removed by this work** |
| Passcode sensitive-area unlock | Present | `src/server/actions/passcode.ts`; reused for payroll/ABA areas |
| Employer navigation | Present | **Hiring \| Workplace** workspace switch (`employer-sidebar.tsx`), route-aware + remembered on shared pages; Requests retitled "Hiring approvals" inside Hiring (no new main tab) |
| Employee navigation by lifecycle | Present | Stage-driven nav (`seeking/getting_started/working`) from offer/employment records; pipeline labels never grant workplace access; Find work stays private in all stages |
| Leave & sickness reporting | Present (foundations) | Absence report vs leave request distinguished; **no balances invented**; approved leave feeds gap alerts; statutory accrual/evidence rules still need verified implementation before balances or leave pay are shown |
| Internal extra-hours requests | Present | Employee request → manager decision → accepted proposal → separate manager confirmation; requesting never assigns; cross-employer shifts never shown |
| Team/workplace messaging | Present (core) | Employment/member-authorised DM + workplace rooms in Messages (Team \| Hiring), dedupe, idempotent sends, read cursors; in-app only — no SMS/push claimed; shift-linked rooms/announcements not yet built |
| Candidate entitlements + score-tie promotion | Present (no charging) | Server-side `UserEntitlement` only; canonical score desc, paid priority only within equal scores, "Promoted within score" label; Plus not on sale — pricing/consumer/employment-agent review still required |
| Application assistant (policy auto-apply) | Present (demo) | Versioned policy + review queue; unknowns/unanswered questions/unknown pay → review, never fabricated; caps, dedupe, withdrawal suppression, submit-time revalidation; Matchbase-hosted jobs only |

## Hard constraints carried into design
- Demo calculations, synthetic rule packs, synthetic signing and ABA test files are **labelled synthetic** and cannot be used for live payment/reporting.
- No TFN/bank/identity/super values are stored in the demo store, candidate records, logs, or client payloads. Payroll profiles store only masked/status fields in demo mode.
- `hired` stage never activates employment; activation is an explicit transition.
- Unknown availability/qualification/rule compliance shows as **unverified/needs confirmation**, never eligible.

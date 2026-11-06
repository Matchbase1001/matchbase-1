# Major update scope

Reconciled on 2026-11-05 against `afe0eb0` plus the uncommitted Stage A and internal-first cover edits. A screen, table, or adapter is not treated as a finished workflow.

Classifications:

1. Implemented and verified.
2. Implemented but requires improvement.
3. Partially implemented.
4. Missing.
5. Externally blocked.

Nothing below is `verified in staging`. Demo tests are named where they were actually run.

## Original production programme

| Capability | What exists | Works end to end? | Missing | Dependencies | Acceptance | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Cover accounting | `computeCoverage`, `buildCoverPlans`, `getCoverPlan`, `approveCoverPlan` | Demo: Ava 09–17 and Ben 09–13 leave 12 worker-hours; a new 13–17 worker leaves 8. Proposed time is not confirmed cover. | Supabase persistence. Approval still uses `wf()`. | Repo transaction | Claimed reduction matches canonical coverage | 2. Local tests passed. Not production-verified |
| Internal-first recommendations | Planner now exhausts internal staff before candidates | Unit-tested: a 4h internal is kept ahead of an 8h external, then the external fills the rest. One person is still one worker | Cost, freshness, and preference are not separate ranked factors | None for the policy | Policy is explicit and tested | 2. `tests/unit/cover-baseline.test.ts` |
| Type and lint gates for the schedule grid | Hover is `Hover \| null`. Drag refs update in an effect | `tsc --noEmit` exit 0. Stage A eslint exit 0 | Full-repo lint and production build not re-run after this edit | None | Changed files typecheck | 2 |
| Honest labour and shortage labels | Roster tile and banner | Browser, Hybe week of 2026-11-02: `Incomplete` when rates are missing; banner separates confirmed shortage from proposed hours | Award costing still absent | Reviewed rates | Missing rates are not shown as `$0.00` | 2. Browser-checked |
| Interview label without calendar sync | ICS download, in-app confirm, status `Interview scheduled` | Copy matches the missing sync | Two-way Google/Microsoft sync | Provider OAuth | Changes do not imply an external event | 2 |
| Durable journey persistence | Hiring, workforce, messaging, and notification repos plus demo adapters | Several journeys still call `db()` / `wf()` / `commit()`. Supabase mode must not fall back | Remaining call sites in `docs/PRODUCTION_ADAPTER_INVENTORY.md` | Supabase project and applied migrations | Restart, retry, and cross-org denial | 3 |
| Employee portal parity | `src/app/candidate/employee/page.tsx` | Demo shows offers, schedule, and pay sections. Production branch is thinner | Offers, contracts, onboarding, and payslips on the Supabase read | Same database | Own records only. Failures are not empty histories | 3 |
| Private files | Vault gate and some attachment checks | Capture of TFN/bank/super stays off | Tenant-scoped upload, signed download, retention | Storage bucket and KMS | Cross-tenant download denied | 4 for production storage. 5 for KMS |
| Payroll handoff | Synthetic calc, sandbox ABA/STP/super, live ABA blocked | A finalised run is not marked paid. There is no durable approved-hours export batch | Mapping, preview, batch history, provider result import | Provider choice | Operator can trace who, period, and next step | 3. Live payment is 5 |
| Notification delivery | Outbox records, in-app notifications | Email remains unwired. Delivery is not provider acceptance | Adapter, idempotency, bounce, cancel, preferences | Email provider | Tests for success, duplicate, cancel, bad callback. Live send unverified | 3. Live delivery 5 |
| Saved jobs and alerts | Job list and recommendation toggle | No per-user saved jobs or saved searches | Persistence, cadence, closed-job suppression | Notification delivery | No repeat alerts for closed jobs | 4 |
| Entitlements | `orgProductEntitlements` defaults both products on unless settings disable them. Employment does not grant manage permissions | Hiring-only and Teams-only can be forced in settings. Stripe prices are not mapped | Webhooks, migration of existing customers, activation events | Stripe price IDs | Cancellation and conflicting webhooks tested | 5 for commercial mapping. Mechanism is 3 |
| Combined calendar | Shifts and interviews are separate | No worker-owned calendar across employers | Privacy-preserving busy blocks | Stable identity | Other employers see busy, not the other roster | 4 |
| Pay reconciliation | Timesheets, enquiries, payslip models | No trace from planned shift through export to payment | Enquiry ownership through a finalised record | Payroll export | Historical finalised rows are not rewritten | 3 |
| Work Passport | Qualification fields and expiry checks in eligibility | Upload is not verification. No issuer, dispute, or selective share | Those states, plus eligibility reaction | No government connector exists | Revocation changes eligibility. Upload is not "verified" | 4. External verification 5 |
| Forecasting | Gap engine and schedule labour subtotal | No historical demand store or backtest | Instrumentation first | Real history | Facts stay separate from predictions | 4 |

Full Vitest on 2026-11-05: 686 passed, 16 failed. The failures are invitation, onboarding start, and weekly-timesheet fixtures, recorded in `docs/PRODUCTION_READINESS.md`. They are not a production pass.

## Phase 1 — Hiring and employment foundations

### 1. One identity with roles — 3. Partially implemented

Exists: one user record, candidate profile, employment rows, org membership, invitations, and duplicate-employment consolidation by candidate or email. Management permissions come from permission sets, not from being employed (`TEAMS_MANAGE_PERMISSIONS`).

Does not fully work: account recovery and verified contact delivery depend on an unwired email provider. Linking stops same-org duplicates; it is not a reviewed identity-merge product. Leaving an employer does not have one tested access-revocation journey across messages, files, and historical pay.

Acceptance not met until a person can apply, join, and keep one profile without a second account in Supabase mode, including recovery.

### 2. Candidate job discovery — 3. Partially implemented

Exists: `/candidate/jobs` keyword search, city/label text filter, employment type display, salary when the job has one, two-way fit explanation, recommendation section behind a preference.

Missing: distance, pay-period and hours filters, skills/qualification/availability filters, freshness and closed-job handling in the list, saved jobs, saved-search alerts. Location match is a string include, not a reliable distance. Jobs with no salary omit the figure rather than inventing one. The page reads `db()` only.

### 3. Reusable applications — 3. Partially implemented

Exists: profile and résumé reuse, screening questions, withdraw, duplicate application guard in the hiring repo, explanations. Mandatory questions are not auto-answered.

Missing: a durable draft that survives an interrupted submit, an explicit review step as its own state, and document version history. Not verified as a second-job apply that skips unchanged fields in the browser.

### 4. Employer vacancy management — 3. Partially implemented

Exists: job create wizard, publish permissions, requirements, hosted apply, CSV import with validation. Templates exist in the hiring model.

Missing from this pass: verified pause, close, archive, duplication, published-change history, and a browser journey that publishes and receives an application without demo-store access. SEEK, Indeed, and LinkedIn are source labels only. They are not integrations.

### 5. Hiring decision workflow — 3. Partially implemented

Exists: application stages, clarifications, interview propose/confirm/reschedule, feedback, offers, notes, audit events, ICS download.

Missing: comparison view, consistent candidate updates on vacancy closure, and a tested path from publish to accepted offer on Supabase. Private notes and candidate-visible updates exist as different records. Their separation was not re-tested here.

### 6. Verification and qualification lifecycle — 3. Partially implemented

Exists: work-rights yes/no and free text, qualification name and expiry, eligibility codes for missing and expired qualifications, onboarding task "work-rights evidence".

Missing: reviewer outcome distinct from self-report and upload, renewal reminders, correction and dispute. No government or issuer connector is present, and none is claimed.

### 7. Onboarding and employee records — 3. Partially implemented

Exists: offer handoff, direct employment, onboarding checklist, contract status, payroll-readiness snapshot, offboarding worker.

Missing: policy acknowledgement, role-specific induction beyond the fixed checklist, emergency-contact access rules, and a shared employee/manager view of every blocker. A full LMS is out of scope. The lightweight acknowledgement flow is still absent.

### 8. Everyday workforce functions — 2 for demo roster flows, 3 overall

Exists and recently exercised in demo: week grid, draft move including published assignments, proposals, attendance and timesheet actions, leave, swaps, extra hours.

Not accepted yet: every request does not yet have one owner, history, notification, and next action on a durable store. Open-shift claiming is not a completed workflow. Historical access after offboarding is incomplete on the Supabase employee page.

## Phase 2 — One platform

### 9. Rostering operations — 3. Partially implemented

Exists: week grid, workplace filter, copy week, publish, headcount gaps, qualification and overlap checks, unverified-rules warning inside eligibility.

Removed from the schedule toolbar earlier: bulk edit, templates, and generate-draft controls. The underlying modules may still exist but are not a finished manager workflow. Award and rest rules are not described as compliant. Week copy and publish notifications were not re-tested in this pass.

### 10. Unified availability — 3. Partially implemented

Exists: weekly availability, dated exceptions, confirmations, roster unavailability display, and the new baseline so an assigned person is not counted twice.

Missing: one model that also includes personal busy time and other employers, freshness prompts, and a written rule for which edits need employer acknowledgement. Cross-employer privacy is not implemented because the combined calendar is missing.

### 11. Communication — 3. Partially implemented

Exists: hiring dock and team messages through `MessagingRepo`, with participant checks. Chat does not approve leave or pay.

Missing: workplace announcements, required acknowledgements, reliable unread across products, and a checked deep link from a message to the authoritative record. Access after employment ends was not re-tested.

### 12. Payroll and accounting handoff — 3, with live payment 5

Exists: approved timesheets, synthetic calculation, blocked live ABA, sandbox STP and super that are not lodgement.

Missing: the one durable export batch, mappings, preview, retry protection, and result reconciliation described in `docs/PAYROLL_DEPENDENCIES.md`. No provider has been selected in this update, so a provider-specific adapter was not invented.

### 13. Interview and calendar connection — 3. Partially implemented

Exists: timezone on the interview, ICS download, location or link field, in-app confirm and reschedule.

Missing: ICS updates and cancellation files, reminder delivery, and availability conflict checks against the worker calendar. Google and Microsoft sync are not implemented. They stay disconnected on purpose.

### 14. Operational reporting — 3. Partially implemented

Exists: hiring analytics counts and a CSV export that strips candidate names. Schedule gaps are computed from assignments.

Missing: attendance, timesheet, leave, payroll-exception, onboarding, qualification-expiry, and notification-failure reports tied back to source rows. Demo analytics must not be read as operational history. This pass did not trace a funnel count to its rows.

### 15. Modular adoption — 3, commercial SKUs 5

Exists: Hiring and Teams shells, permission gates, and settings that can turn a product off. A hiring user is not forced through payroll to publish. Employment alone does not grant manage rights.

Missing: a first-run path per product that is tested, and Stripe price mapping. Both products stay on unless settings say otherwise, so current access is not removed. That is a holding decision, not a finished commercial model.

## Phase 3 — Staffing intelligence

### 16. Gap detection — 2 in the domain, 3 in the product

`computeCoverage` and the schedule banner use confirmed and accepted assignments for shortage, and they name proposed hours separately. Leave, cancellation, qualification changes, and attendance exceptions do not all rebuild one prioritized queue with an owner and a time-until-need. The roster banner was seen in the browser. The wider queue was not.

### 17. Internal-first cover — 2. Implemented locally

The planner's policy is now: exhaust internal marginal minutes, then consider external candidates. It is not described as a global optimum. A unit test locks the order. Same-person double count remains covered by the baseline tests. Cost and confidence are not yet shown per recommendation.

### 18. External handoff — 3. Partially implemented

Approving a plan can create one recruitment request keyed by shift and revision, and it does not confirm the worker. Talent pools and invitations exist. The chain from remaining gap through job, application, offer, onboarding, assignment, and attendance is not one tested journey, and retry safety is only covered for the request and the proposal insert in demo.

### 19. Cost-aware decisions — 3. Partially implemented

Known hourly rates can form a subtotal. Missing rates render as `Incomplete`. The cover plan says cost is not verified. Penalties, overtime comparisons, and hiring-versus-cover cost are not calculated. No invented rate is used to fill the tile.

### 20. Forecasting foundations — 4. Missing

No historical required-versus-staffed series, fill rate, time-to-fill, forecast version, or accuracy report. Rule-based cover plans are not predictions. Automated demand forecasts stay off until real history and a backtest exist.

### 21. Outcome feedback — 4. Missing

Assignment and application statuses exist, but there is no consented outcome record that explains whether a recommendation produced attendance without building a worker score. Disputed events must not become automatic penalties. That rule is a constraint on future work, not a feature that exists.

## Release gate

The major update is not complete.

| Gate | Disposition |
| --- | --- |
| Every requirement has a disposition | This file |
| Required workflows implemented through UI, server, data, auth, and notifications | Not met |
| Candidate, direct-hire, workforce, and shortage-to-hire journeys tested | Not met |
| Duplicate, concurrent, stale, and failure paths | Only cover approval retry and stale revision |
| Mobile core tasks | Not re-tested |
| Production mode independent of demo state | Not met. Cover plan still uses `wf()` |
| Claims match capability | Payroll, email, verification, and forecasting are not claimed as live |
| External blockers named | Email provider, Supabase project, payroll provider, Stripe price IDs, KMS, calendar provider, independent payroll review |
| Docs match behaviour | This file, `docs/IMPLEMENTATION_ROADMAP.md`, `docs/PRODUCTION_READINESS.md` |
| No inert success | Live ABA, STP, super, and calendar sync stay blocked or labelled disconnected |

## Award, breaks, rates, and promotions

Local only. Not staging. The major update is still not complete.

| Capability | What exists | Works end to end? | Missing | Status |
| --- | --- | --- | --- | --- |
| Confirmed instrument | Employee field, server action, employment-tab form, organisation check | Demo write path. Supabase column is in a migration that has not been applied here | Duty search, source links, review queue, employee notification | 3 |
| MA000004 ordinary breaks | Clause 16 Table 3 after confirmation. Incomplete placement is refused | Shift create and the create-sheet preview. Other screens do not yet show the same plan | Attendance recording of missed or interrupted breaks | 3 |
| Actual versus planned breaks | Planned meals are not copied onto the timesheet. Reconciliation deducts recorded or attested unpaid time once | Unit-tested. Not walked in the browser | Manager review UI | 3 |
| Rate catalogue | Validated import, effective dates, one casual loading, above-award retention | No live Fair Work feed. Unreviewed rows do not become wages | Credential, scheduler, affected-employee preview | 3 for the import. 5 for the live API |
| Promotions | Effective-dated approved changes, duplicate key ignored, higher duties unresolved | Does not rewrite payslips. Does not yet feed payroll export | Notification and impact preview on future shifts | 3 |

## Next implementation

1. Move `getCoverPlan` and `approveCoverPlan` onto `getWorkforceRepo()` so Supabase mode does not touch the demo store.
2. Add the durable approved-hours export batch with no payment claim, using `reconcileBreaks` and `rateOnDate`.
3. Saved jobs can wait until notification delivery has an adapter and tests.
4. Do not add a forecast model, a verification provider, a guessed award rate, or a second messaging inbox.

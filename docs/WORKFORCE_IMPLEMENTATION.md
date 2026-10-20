# Workforce implementation — progress

Companion to `WORKFORCE_GAP_ANALYSIS.md`. Updated every session. Live payroll/signing/ABA/STP gates stay **blocked** per `PAYROLL_COMPLIANCE_REGISTER.md`; synthetic demo paths are labelled synthetic.

## Data relationships (demo store mirrors SQL migration `20261020000001_workforce_payroll.sql`)

```
Organisation ── Workplace (org.workplaces)
Employee (orgId, userId?, candidateId?, workplaceIds, employment dates/status, version)
ShiftDemand (orgId, workplaceId, role/skill, startsAt/endsAt instants, tz, requiredHeadcount, status, revision)
ShiftAssignment (shiftId, employeeId, startsAt/endsAt, status, version)   breaks[] on demand/timesheet
CoverageGap (derived, stable id = shiftId, revision = shift revision, segments[])
RecruitmentRequest (gapShiftIds, workplace, role, headcount, employmentTypes, start, budgetCents,
                    status draft→submitted→approved/rejected→recruiting→filled/closed/cancelled,
                    revisions[], jobId?, idempotencyKey unique per org)
Offer (applicationId, jobId, requestId?, revision, terms, status, expiry)  Contract (offerId+revision, templateVersion,
                    contentHash, status, signatures[])                   OnboardingTask (employeeId, kind, status, provenance)
PayrollProfile (employeeId, masked status only in demo, classification, paySchedule)
RulePack (id, status: synthetic|reviewed, effectiveFrom/To, rates in cents/bps, provenance)
PayrollReadiness (computed blockers, fingerprint of employment+contract+profile+rules, handoff ack)
Timesheet (employeeId, shiftId?, actual intervals, breaks, status, revision, approverId, consumedByPayRunId?)
PayRun (orgId, period, status, synthetic flag, inputSnapshot, lines[], totalsCents, version)
Payslip (payRunId, employeeId, lines snapshot)   AbaExport (payRunId, contentHash, totals, actor, downloads[]) — live blocked
OutboxEvent (type, payload summary, delivery: in_app_only|blocked, attempts)
```

State transitions: request lifecycle above; offer `draft→issued→accepted/declined/withdrawn/expired` (stale revision cannot be accepted); contract `draft→issued→signed/declined/revoked` (signed content frozen); employee `pending→onboarding→active/inactive` (activation ≠ payroll readiness); timesheet `draft→submitted→approved/returned` (corrections = new revision; approved version consumed by ≤1 pay run); pay run `draft→calculated→approved/finalised` (finalised freezes snapshots; later corrections = adjustments).

## Phases
1. ✅ Gap analysis, baseline, domain relationships, permission design (this doc + gap doc).
2. 🟡 Production foundations: additive SQL migration + RLS for workforce tables, TS/SQL permission parity. Supabase runtime/Auth/storage **not** wired; startup guard retained. Demo backfills (no reseed destruction).
3. ✅ Employees, roster, interval coverage, internal options (demo runtime).
4. ✅ Recruitment requests → existing job (idempotent convert/link), dated matching helpers. General recruitment untouched.
5. ✅ Structured offers, versioned contracts, synthetic signing (hash, consent, frozen versions; live signing disabled label).
6. ✅ Secure onboarding (synthetic/status-only payroll fields; live sensitive submissions rejected), operational activation, computed readiness blockers.
7. ✅ Timesheets, synthetic native payroll calc (integer cents), readiness handoff snapshot/ack (native, idempotent), pay-run approvals. Live calc/export blocked.
8. 🟡 Payslips from finalised synthetic runs; ABA generator + golden tests exist but **live export blocked**; STP/super status models blocked/unconfigured; reconciliation = pay-run totals + export ≠ paid.

## Deterministic demonstration (seeded, Northwind)
Next Saturday 09:00–17:00 `Australia/Sydney`, needs 3, one fully assigned, second covers 09:00–13:00 only → gap = 1 person 09:00–13:00, 2 people 13:00–17:00. Employer reviews internal options → request → separate approver approves → convert creates/links one job (retry-safe) → offer → candidate accepts current revision → synthetic sign → one employee (idempotent) → readiness blockers visible → activation under policy → timesheet by employee, approved by a different approver → synthetic pay run + payslip; ABA live download blocked (synthetic), export never marks paid.

## Session log
### 2026-10-20 (audit round) — diagnostics D1–D9, roster builder, gap queue, employee portal (on top of `8dab0e5`)
Note: `Matchbase-latest-audit-2026-10-20.md`, the supplied diagnostic test file and `Matchbase-employee-premium-plan.md` were **not present** in this environment; the nine diagnostics were reconstructed from §1 of the brief as `tests/unit/workforce-diagnostics.test.ts` (8 failed before, all pass after; D6 idempotency already held). The uncommitted marketing homepage work was preserved untouched and its e2e passes.

**Fixed (with failing-then-passing tests)**
- **Planner accounting rewritten** (`src/lib/workforce/planner.ts`): exact micro-segmented headcount/capacity — one person contributes at most one simultaneous worker (the old layer subtraction counted one person as up to `required` workers), overlapping demand accumulates, breaks (`unavailableIntervals`) are never covered time, remaining intervals/counts are true segments, the hidden 4-person cap is gone, and plans are explicitly `planKind: "potential"` — never confirmed staffing.
- **Plan approval** (`approveCoverPlan`): any external candidate in a plan creates/links the recruiting next step even at zero remaining minutes; nested failures are collected and reported (`failures[]`); retries are idempotent (existing proposals/requests are recognised, not duplicated).
- **Marketplace policy at the server** (`getCoverPlan`): external suggestions require `marketplace:search`, use `isDiscoverableBy` (opt-in/pause/hidden-org/**applicant-only**), show **aliases only** (real names leaked before), and exclude candidates with known essential skill/qualification failures; unknown qualification currency or stale (>14d) availability degrades to needs-confirmation. Availability alone is not eligibility.
- **Timesheet corrections**: duplicates are now rejected even over payroll-consumed work; the only path is a linked correction (`correctsTimesheetId`, domain + migration).
- **Input versioning**: `readinessFingerprint` now includes the employee hourly rate and record version, so a rate change invalidates handoffs; pay runs store per-employee `inputFingerprints` and approval revalidates them (changed terms → `needs_recalculation`, never silent finalisation). Maker/checker unchanged.
- **Recalculation atomicity**: authorisation + sensitive unlock happen first; the replacement is prepared and validated (reclaiming only its own reserved inputs) **before** the original is cancelled — a failed/expired unlock leaves the draft and reservations intact. (Demo store is sequential; the production adapter must wrap this in one DB transaction — noted in code.)
- **Roster builder** (§2): `EmploymentConditions` (contracted min/target/desired-extra hours, rest, agreed pattern; domain + migration `20261020000003`) and `src/lib/workforce/roster-builder.ts` — deterministic greedy draft over actual demand reusing `internalOption` hard checks (availability, leave, conflicts, weekly max, rest, DST/overnight via strict coverage); unmet contracted minimums reported separately from uncovered demand; proposals only, publication/confirmation stay separate. Roster page gained a preview/apply panel.
- **Gap queue** (§3): `gapQueue()` keyed `shift@revision:interval×missing` (deduplicated, recomputed from live records) + `queueGapAlerts()` writing one in-app outbox alert per new key on publish/draft-apply. Delivery remains honestly `in_app_only` — no email/SMS provider is configured, and that is stated rather than faked.
- **Employee portal** (§4): work-portal access derives from employment records (`portalEmployments`); `/candidate/employee` no longer requires a candidate record, and `respondAssignment` authorises from the employment link — tested for an imported employee with no candidate profile, plus a stranger-denial case.

**Deliberately not done / still gated**: no verified tax/award engine (supported combinations are now enumerated in the compliance register — live calculation remains NONE); no STP/Payday Super/bank acceptance; no production storage/encryption/signing; CV Studio and candidate-paid tools were **not** built (only the `desiredExtraHoursPerWeek` schema hook exists) — launching employee charging needs the reviewed commercial/legal decisions the brief requires. Public marketing pages reviewed: workforce copy already states payroll is synthetic/unavailable; no conflicting exclusivity or one-click claims found.

**Tests**: lint pass (5 warnings, pre-existing), typecheck pass, `npm test` **242/242** (23 files incl. PGlite RLS over migrations through `20261020000003` and TS/SQL permission parity), build pass, Playwright marketing + workforce + two-sites **11/11** against the local dev server.

### 2026-10-20 (later) — Phase 1 invariants, Today/nav, Fill these hours, pay-run lifecycle (on top of `ab04501`)
Baseline rechecked: `main` @ `ab04501`, uncommitted prior-session changes preserved. Regression tests written first (`tests/unit/workforce-invariants.test.ts`), then fixes:

**Phase 1 — invariants corrected**
1. **Timesheet scope/permission**: `createTimesheet` no longer looks employees up globally with only `roster:edit`. Non-self creation requires the new dedicated `timesheets:create` permission (TS `src/lib/access/permissions.ts` + SQL `app.role_permissions()` in migration `20261020000002_workforce_invariants.sql`, parity-tested) and rejects employees of another organisation. Zod-validated input; actual break intervals accepted; a minutes-only total is stored as `unpaidBreakMinutes` — no break position is invented at shift start anymore. Timezone comes from the rostered shift/organisation, not a hardcoded `Australia/Sydney`. Entries with no confirmed roster assignment are flagged `unrostered` for review.
2. **Assignments**: `assignInternal` no longer confirms the whole shift. It creates a **proposal** carrying only the employee's actual covered interval; unknown/unverified options cannot be proposed. New `respondAssignment` (employee) and `confirmAssignment` (manager; revalidates eligibility, acceptance status, version and remaining demand). `shiftGaps` counts **confirmed only** — proposals/acceptances never reduce operational gaps. Eligibility derives from stable codes (`internalOption().codes`), never message text.
3. **Coverage**: `strictDatedCoverage` rewritten — availability's own timezone, true-midnight day splitting, wall-clock segment minutes (DST gap/ambiguity safe), confirmation precedence with expiry, structured exceptions, exact merged `coveredIntervals`. `computeCoverage` also returns `uncoveredWorkerMinutes`. Recruitment `coversSlot()` untouched.
4. **Requests/jobs**: requests capture **all** gap intervals (`gapIntervals`) and peak missing headcount; conversion rechecks live need, resolves locality via `searchLocalities` (city guessing removed — unresolvable workplace = honest error), and an unpublished fallback draft no longer masquerades as `recruiting` (status stays `approved` with a revision note). Duplicate-active protections retained.
5. **Pay runs**: `createSyntheticPayRun` now takes schedule/period/payday/employee selection, filters by **work date in the timesheet's timezone**, and **reserves** inputs (`reservedByPayRunId`) instead of consuming them. `cancelPayRun`/`recalculatePayRun` release reservations; approval revalidates the locked input snapshot — changed inputs flip the run to `needs_recalculation` and refuse finalisation. Consumption happens only at finalise. Creator ≠ approver enforced with no owner bypass; sensitive unlock (`requireUnlocked`) added to prepare/approve/ABA/payroll-data actions.
6. **Calculator**: kept as the explicitly synthetic fixture adapter, but now takes the employee's reviewed `hourlyRateCents` (from the accepted offer), exact BigInt `mulBps`, and splits entries at true local day boundaries. Unsupported cases still fail closed.
7. **ABA**: trailer totals fixed via the self-balancing policy — credit details (50) plus one balancing debit (13) on the trace account; net = credits − debits = 0. New independent `parseAba` recomputes totals by transaction code and cross-checks the trailer. Live download remains blocked (no bank acceptance / payroll verification) and the UI now shows that blocked state instead of an erroring button.
8. **Offers/contracts/onboarding**: contracts require an **accepted** offer; signing rechecks offer status, revision match, expiry and content hash under the live record. Onboarding review requires `submitted` evidence and org scope. Employee `hourlyRateCents` is set from the accepted offer at onboarding.
9. **Employee context**: new `src/server/auth/employee.ts` — employments are listed per user; the active one is explicit (`?employment=`) and never the first global record. Candidate nav gains discoverable **Work**/**Pay** entries.

**Phase 2 — navigation & Today**: employer primary nav is now **Today, Roster, Hiring, People, Pay** (everything else under "More", URLs unchanged); employee nav **Today, Work, Pay, Messages, Profile** (+ job-seeking links). Shared derived task model `src/server/services/today.ts` (no editable counters) powers the employer dashboard "Today — what needs you" card (shifts at risk, cover to confirm, time to approve, starter blockers, payroll blockers, requests) and the employee Today card. ActButton toasts now state the specific outcome.

**Phase 5 — Fill these hours**: `src/lib/workforce/planner.ts` (deterministic greedy marginal-coverage heuristic, disclosed as not globally optimal; no double-counting; contingent vs confirmed-eligible shown; cost "not verified") + roster `CoverPlanPanel` + `getCoverPlan`/`approveCoverPlan` actions (internal proposals + one idempotent recruitment request for the remainder; publishing/hiring remain explicit).

**Acceptance scenario verified by tests**: Saturday 3-needed 09:00–17:00 with one full + one 09:00–13:00 cover = gaps missing 1 then 2 = **12 uncovered worker-hours**; a partial (09:00–13:00) proposal persists only 09:00–13:00 and removes nothing until accepted + confirmed; complementary planner contributions sum exactly to covered minutes; cross-tenant timesheet creation is rejected; pay-run reserve → cancel → release → stale-input refusal → finalise-by-different-approver → consume.

**Tests this session**: lint pass (4 pre-existing warnings), typegen+typecheck pass, `npm test` **229/229** (22 files; +13 new invariant tests), production build pass, new `tests/e2e/workforce-flow.spec.ts` **4/4** against the local dev server. PGlite RLS suite runs the full migration sequence including `20261020000002`.

**Still blocked (unchanged, explicit)**: live payroll calculation (no reviewed rule pack / qualified signoff), ABA download, STP, Payday Super, direct salary initiation; production Supabase runtime/Auth/storage; real TFN/bank/identity capture. Phases 3 (full Xero-structured payroll workspace beyond Prepare/approve basics), 4 (clock-in state machine, swaps, leave balances, pay cases) and 6 (command receipts/outbox durability) are **not** complete — see gap analysis. Do not mark them done for types/buttons.

### 2026-10-20 — phases 1–8 (demo runtime slice)
- Present/reused: jobs/wizard, applications/interviews, marketplace consent, clarifications, permissions, audit/notify, passcode unlock patterns, demo store, seed.
- New: `src/lib/domain/workforce.ts`, `src/lib/workforce/{intervals,coverage,readiness}.ts`, `src/lib/payroll/{calc,aba}.ts`, `src/server/services/workforce.ts`, `src/server/actions/workforce.ts`, employer pages `roster|requests|employees|timesheets|payroll`, employee self-service `candidate/employee`, migration `supabase/migrations/20261020000001_workforce_payroll.sql`, docs above.
- Acceptance: Saturday partial-gap arithmetic; separate approver default; idempotent request→job and offer→employee; stale offer rejection; readiness invalidation on input change; timesheet single-consumption; ABA totals/golden format; synthetic labelling everywhere.
- Tests: lint pass (4 pre-existing warnings), typecheck pass, unit+integration 216/216 pass (incl. PGlite RLS over the full migration sequence and TS/SQL permission parity), production build pass. E2E (against local dev server): smoke + job-publishing/hiring suites — the draft→publish flow passes after fixing two baseline job-wizard bugs found en route (typed postcode hid suburb suggestions; step pill duplicated the “Review job” button name). Two unrelated baseline e2e failures remain: candidate Jobs list resolves a job title to 2 links, and marked-for-review ordering in `hiring-workflow.spec.ts` — neither touches workforce code; recorded here, not hidden.
- Blockers (unchanged, explicit): production Supabase runtime/Auth/storage parity; live signing legality; ATO/Fair Work/OAIC evidence + qualified signoff; bank ABA acceptance; STP/super implementations. Demo store must never receive live TFN/bank/super data.

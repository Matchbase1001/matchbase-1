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
### 2026-10-20 — phases 1–8 (demo runtime slice)
- Present/reused: jobs/wizard, applications/interviews, marketplace consent, clarifications, permissions, audit/notify, passcode unlock patterns, demo store, seed.
- New: `src/lib/domain/workforce.ts`, `src/lib/workforce/{intervals,coverage,readiness}.ts`, `src/lib/payroll/{calc,aba}.ts`, `src/server/services/workforce.ts`, `src/server/actions/workforce.ts`, employer pages `roster|requests|employees|timesheets|payroll`, employee self-service `candidate/employee`, migration `supabase/migrations/20261020000001_workforce_payroll.sql`, docs above.
- Acceptance: Saturday partial-gap arithmetic; separate approver default; idempotent request→job and offer→employee; stale offer rejection; readiness invalidation on input change; timesheet single-consumption; ABA totals/golden format; synthetic labelling everywhere.
- Tests: lint pass (4 pre-existing warnings), typecheck pass, unit+integration 216/216 pass (incl. PGlite RLS over the full migration sequence and TS/SQL permission parity), production build pass. E2E (against local dev server): smoke + job-publishing/hiring suites — the draft→publish flow passes after fixing two baseline job-wizard bugs found en route (typed postcode hid suburb suggestions; step pill duplicated the “Review job” button name). Two unrelated baseline e2e failures remain: candidate Jobs list resolves a job title to 2 links, and marked-for-review ordering in `hiring-workflow.spec.ts` — neither touches workforce code; recorded here, not hidden.
- Blockers (unchanged, explicit): production Supabase runtime/Auth/storage parity; live signing legality; ATO/Fair Work/OAIC evidence + qualified signoff; bank ABA acceptance; STP/super implementations. Demo store must never receive live TFN/bank/super data.

# Payroll compliance register

Status: **NO live payroll capability is approved.** This register is the evidence log required before any live gate opens. No entry below is signed off, and no Matchbase code may claim ATO / Fair Work / award / OAIC / banking compliance from this document alone.

| Area | Source (official) | Retrieved | Effective | Test evidence | Qualified signoff | Status |
|---|---|---|---|---|---|---|
| PAYG withholding, TFN declarations, STP Phase 2 | ato.gov.au | — | — | none | none | **Blocked** — needs current ATO spec + test environment evidence |
| Super guarantee, choice, stapling, payment/reporting | ato.gov.au | — | — | none | none | **Blocked** |
| Awards / agreements, penalties, overtime, breaks, minimum engagements | fairwork.gov.au + applicable instruments | — | — | none | none | **Blocked** — coverage is per-employee/instrument; unsupported cases fail closed |
| Privacy (TFN, identity, bank data), OAIC APPs | oaic.gov.au | — | — | none | none | **Blocked** — production encrypted storage, retention/deletion rules, key rotation not built |
| ABA file format + bank acceptance | Employer's bank specification | — | — | synthetic golden files only (`tests/unit/workforce-payroll.test.ts`) | none | **Blocked for live export** — bank acceptance testing required per bank |

## Exactly which combinations are supported today (2026-10-20)

- **Live payroll calculation: NONE.** The only calculator is the explicitly synthetic fixture adapter (`SYNTHETIC_RULE_PACK`, invented rates, flat synthetic withholding/super). It supports, for demonstration only: hourly earnings at an employee's recorded synthetic rate, weekday penalty multipliers, one weekly ordinary-hours threshold, integer-cent arithmetic.
- **Blocked with an actionable reason (fail closed):** any entry outside the fixture's effective dates; entries over 24h; entries with no payable time after breaks; every live ABA download; STP; superannuation/Payday Super; termination/final-pay; award/agreement interpretation for any real instrument (cafe/restaurant/fast-food/hotel staff must never share one assumed award).
- Pay-run mechanics that ARE implemented at demo grade: schedule/period/payday selection, input reservation/release, locked input snapshots + readiness fingerprints (rate/classification/rule/profile changes invalidate approval), maker/checker approval, consumption only at finalisation, linked timesheet corrections.
- No signoffs exist in this register and none may be inferred from tests passing.

## Gates that stay closed until evidence exists
1. Live sensitive-data collection (TFN/bank/super/identity documents).
2. Live (non-synthetic) pay-run approval for payment purposes.
3. Live ABA download.
4. STP generation-as-lodgement, super payment/reporting (status models only).
5. Any claim of award-correct costing.

## What would unblock each gate
Named official source URLs + retrieval dates, effective-dated rule-pack fixtures reviewed against those sources, qualified legal/payroll reviewer signoff recorded here, bank acceptance test output for ABA, and production storage/Auth/RLS parity tests passing.

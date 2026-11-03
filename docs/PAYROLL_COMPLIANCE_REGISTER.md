# Payroll compliance register

Status: **NO live payroll capability is approved.** This register is the evidence log required before any live gate opens. No entry below is signed off, and no Matchbase code may claim ATO / Fair Work / award / OAIC / banking compliance from this document alone.

| Area | Source (official) | Retrieved | Effective | Test evidence | Qualified signoff | Status |
|---|---|---|---|---|---|---|
| PAYG withholding, TFN declarations, STP Phase 2 | ato.gov.au | — | — | sandbox adapter only (`src/lib/payroll/reporting/stp-sandbox.ts`) — never invents live ATO acceptance | none | **Blocked** — needs current ATO spec + test environment evidence |
| Super guarantee, choice, stapling, payment/reporting | ato.gov.au | — | — | sandbox adapter only (`super-sandbox.ts`) | none | **Blocked** |
| Awards / agreements, penalties, overtime, breaks, minimum engagements | fairwork.gov.au + applicable instruments | — | — | none | none | **Blocked** — coverage is per-employee/instrument; unsupported cases fail closed |
| Provisional retail pack `au_retail_provisional_v1` (GRIA 2020-style) | fairwork.gov.au GRIA — **not verified** | — | pack `effectiveFrom` 2026-01-01 | provisional fixtures in `docs/payroll-validation/FIXTURES.md` + unit tests | none | **Blocked for live use** — status `pending_review`; DEMO/REVIEW only |
| Provisional hospitality pack `au_hospitality_provisional_v1` (HIGA 2020-style) | fairwork.gov.au HIGA — **not verified** | — | pack `effectiveFrom` 2026-01-01 | provisional fixtures + unit tests | none | **Blocked for live use** — status `pending_review`; DEMO/REVIEW only |
| Sandbox payment provider | N/A (never real money) | — | — | idempotency / timeout unit tests | none | **Sandbox only** — live channel refused |
| Privacy (TFN, identity, bank data), OAIC APPs | oaic.gov.au | — | — | none | none | **Blocked** — production encrypted storage, retention/deletion rules, key rotation not built |
| ABA file format + bank acceptance | Employer's bank specification | — | — | synthetic golden files only (`tests/unit/workforce-payroll.test.ts`) | none | **Blocked for live export** — bank acceptance testing required per bank |

## Exactly which combinations are supported today (2026-11-03)

- **Live payroll calculation: NONE.** Calculators available for demo/review: `SYNTHETIC_RULE_PACK` (status `synthetic`) plus provisional retail/hospitality packs (status `pending_review`). All non-`reviewed` packs force pay runs to `synthetic: true`. Flat synthetic withholding/super only.
- **Provisional packs are not awards.** They ship ordinary/penalty *structures* for engine validation. Passing fixture tests ≠ Fair Work compliance. Sign-off checklist: `docs/payroll-validation/SIGN_OFF_CHECKLIST.md`.
- **Blocked with an actionable reason (fail closed):** entry outside pack effective dates; unknown pack id; entries over 24h; no payable time after breaks; termination final-pay beyond unused-leave estimate stub; backpay across pack versions without snapshot; cross-border work; every live ABA download; live STP/super/payment channel; award interpretation for any real instrument.
- **Sandbox adapters (demo):** payment submit/status/webhook reconcile (no double settle); STP reject→correct→accept; super separate workflow. Labels state they are not lodged.
- Pay-run mechanics that ARE implemented at demo grade: schedule/period/payday + optional provisional pack selection, input reservation/release, locked input snapshots + readiness fingerprints, maker/checker approval, consumption only at finalisation.
- No signoffs exist in this register and none may be inferred from tests passing.

## Gates that stay closed until evidence exists
1. Live sensitive-data collection (TFN/bank/super/identity documents).
2. Live (non-synthetic) pay-run approval for payment purposes.
3. Live ABA download.
4. STP generation-as-lodgement, super payment/reporting (status models only).
5. Any claim of award-correct costing.

## What would unblock each gate
Named official source URLs + retrieval dates, effective-dated rule-pack fixtures reviewed against those sources, qualified legal/payroll reviewer signoff recorded here, bank acceptance test output for ABA, and production storage/Auth/RLS parity tests passing.

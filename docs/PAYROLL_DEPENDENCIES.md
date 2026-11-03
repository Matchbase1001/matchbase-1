# Payroll dependencies classification

Honest status of payroll / pay-adjacent integrations. A local simulator is **not** evidence that a live integration is complete.

| Area | Bucket | Status | Notes |
| --- | --- | --- | --- |
| Native hours → gross calculator (`lib/payroll/calc.ts`) | **C** | Implemented; live wages gated | Salaried period path via `salary-period.ts`. Provisional packs `pending_review`. |
| Award / rule packs | **C** | Fixtures exist | Independent Fair Work / payroll specialist sign-off required (`docs/payroll-validation/`). |
| PAYG withholding | **D / C** | Synthetic tables only | Not ATO-certified schedules. Do not treat as production PAYG. |
| Sensitive TFN / bank capture | **D** (vault eng **A**/unit; live capture gated) | Vault schema/API/masks shipped; UI capture off | Production KMS (**B**) + independent review (**C**) before live capture. See `docs/SENSITIVE_DATA_VAULT.md`. |
| Bank payment / ABA | **B** | Sandbox adapter + payload mapping | Needs bank/ABA acceptance credentials. No live settlement in app. |
| STP (Single Touch Payroll) | **B** | Sandbox payload + durable submission shape | Needs SSP credentials + webhook/callback verification. |
| Super lodging | **B** | Demo authorisation + sandbox | Needs clearing-house credentials. Demo codes are not lodging. |
| Payment provider webhooks | **B / D** | Stripe billing separate from wages | Wage disbursement is not Stripe Checkout. |
| `salary_and_overtime` arrangement | **D** | Explicitly rejected when unsupported | Calculator must not silently use weekly salary. |

## Bucket legend

- **A** — Implemented & verified (demo/unit/integration).
- **B** — Implemented against a real provider contract; awaiting credentials.
- **C** — Implemented; awaiting independent payroll verification before live wages.
- **D** — Unfinished engineering (not a credential excuse).

## External dependencies (exact)

1. Production Supabase project (Auth + RLS + migrations including scheduled jobs).
2. `OFFBOARDING_JOB_SECRET` or `CRON_SECRET` for `POST /api/internal/offboarding/run`.
3. Email provider (`EMAIL_*`) for invitation delivery.
4. Live payment / ABA channel credentials (not configured in repo).
5. STP Software Service Provider credentials + callback URL.
6. Super clearing-house credentials.
7. Independent payroll validation sign-off before unlocking live wage finalisation.

## What this app will not claim without evidence

- Successful live bank payment or settlement.
- Successful statutory STP lodgement.
- Successful super fund lodging.
- Production-ready PAYG amounts.

Sandbox and demo paths must keep honest labels (`sandbox`, `demo — not paid`, `not lodged`).

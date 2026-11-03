# Sensitive data vault (TFN / bank / super)

## Classification (honest)

| Layer | Bucket | Status |
| --- | --- | --- |
| Encrypted storage schema + server interfaces | **A (demo/unit)** | Shipped this pass — see below |
| Env KEK path for local/test envelope crypto | **A (test)** | Works with `VAULT_KEK_PROVIDER=env` |
| Production KMS (AWS KMS / HSM) | **B** | Stub only — fails clearly without inventing keys |
| Restricted read/write + purpose + audit | **A (unit)** | Shipped; not wired to live UI capture |
| Masked display helpers + emit-path redaction | **A (unit)** | Shipped |
| Dual-control change verification | **A (unit)** | Shipped for replacements |
| Retention / rotation / recovery execution | **D / B** | Stubs with `INCOMPLETE` markers; needs KMS + jobs |
| Live UI capture of real TFN/bank/super | **D (gated)** | **Disabled** — must stay off |
| Independent security/privacy validation | **C** | **Not started** — only after this engineering exists |

**Do not** label unfinished vault work as “awaiting credentials.”  
**Do not** treat this doc as bucket **C** complete — **C** is an independent review that comes **after** implementation (**D→A**).

Previously: only masked/status fields on `payroll_profiles`. That remains the **only** payroll-profile storage path for the demo UI.

---

## What shipped (this engineering pass)

### Code

| Area | Location |
| --- | --- |
| Types, AES-256-GCM envelope crypto, masks, redaction, capture gate | `src/lib/vault/**` |
| KEK boundary, memory store, access, audit, dual-control, retention stubs, evidence, API, emit guards | `src/server/vault/**` |
| UI refuse / gate actions (no live write) | `src/server/actions/vault.ts` |
| Notification + audit detail redaction | `src/server/services/audit.ts` |
| Env knobs | `src/config/env.ts` (`VAULT_KEK_*`, `VAULT_AWS_KMS_KEY_ID`, `VAULT_LIVE_CAPTURE`) |
| SQL tables (not applied live) | `supabase/migrations/20261104000011_sensitive_data_vault.sql` |
| Unit tests (synthetic values only) | `tests/unit/sensitive-data-vault.test.ts` |

### Behaviour

1. **Envelope encryption** — per-secret DEK, wrapped by KEK, AES-256-GCM + AAD (`org:employee:kind`).
2. **KEK providers** — `none` (default, fails clearly), `env` (dev/test), `aws_kms` (**stub**, bucket **B**).
3. **Restricted API** — `writeVaultSecret` / `readVaultSecret` / `getVaultMaskedStatus` require **permission + purpose + audit**. Plaintext never returned for metadata-only purposes.
4. **Dual control** — replacing an existing secret creates a pending change; requester cannot approve.
5. **Masks** — TFN / BSB / account / super member display helpers; UI should use these only.
6. **Guards** — redaction helpers + soft scrub on notification/audit detail; `assertNoSecretsInPayload` for chat/analytics/log boundaries.
7. **Evidence** — encrypted private document pattern (`writeVaultEvidence` / `readVaultEvidence`).
8. **Capture gate** — `LIVE_SENSITIVE_CAPTURE_ENABLED = false`; live UI write actions refuse.

### What is intentionally not enabled

- No live TFN/bank/super form fields writing to the vault.
- Demo `payroll_profiles` remain status/masked only.
- Migration is **not** applied live by this pass.
- AWS KMS Encrypt/Decrypt SDK is **not** wired.
- Retention worker, key rotation job, and backup recovery are **stubs**.

---

## Still needs credentials / external config (Bucket B)

1. Production KMS: `VAULT_KEK_PROVIDER=aws_kms` + `VAULT_AWS_KMS_KEY_ID` + IAM/SDK wiring (current code throws `KMS_PROVIDER_STUB`).
2. Durable Supabase runtime using migration `20261104000011_*` (service-role writes; authenticated masked select only).
3. Scheduled retention / legal-hold job and encrypted backup recovery tooling.
4. Ops runbooks for key rotation and break-glass access.

Env KEK (`VAULT_KEK_BASE64` / `VAULT_KEK_SECRET`) is **not** a production KMS substitute.

---

## Ready for independent review (Bucket C) — when

Schedule **C** only after:

1. Production KMS path is real (not stub) in a non-prod environment, and  
2. Migration applied in that environment, and  
3. Threat model + access/purpose matrix reviewed against OAIC / TFN rule expectations.

Until then, checklist item “Independent security/privacy review of encrypted TFN/bank vault” stays **blocked on engineering + B**, not “in review.”

---

## Current safe product behaviour

- Forms reject raw TFN-shaped / long digit payloads into masked `payroll_profiles` fields.
- Demo mode never claims live TFN/bank capture.
- `refuseLiveVaultCapture` / capture gate keep live sensitive capture **disabled**.
- Tests use **synthetic** values only (e.g. TFN `123456782`, BSB `062-000`, account `12345678`).

See also `docs/PAYROLL_DEPENDENCIES.md` and `docs/PRODUCTION_RELEASE_CHECKLIST.md`.

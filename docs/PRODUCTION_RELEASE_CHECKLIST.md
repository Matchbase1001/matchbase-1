# Production release checklist

Evidence log for Matchbase Workplace / payroll production readiness.  
**Do not mark the product production-ready while any Critical gate is open.**

Last updated: 2026-11-04 (Hiring/Teams: public `/` `/hiring` `/teams` `/pricing`; auth `/app/hiring` `/app/teams`; bottom-sidebar Switch product — see `docs/PRODUCT_ROUTE_MAP.md`. Prior: demo operating-cycle + PGlite through `0014`).

## Classification legend

| Bucket                                                       | Meaning                                                                                                           |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| **A — Implemented & verified**                               | Behaviour complete; automated and/or browser evidence for that behaviour.                                         |
| **B — Implemented & sandbox-tested, awaiting configuration** | Real provider/contract code exists; needs env credentials/scheduler to activate. **Not** for unfinished adapters. |
| **C — Implemented, awaiting independent validation**         | Engineering complete; specialist/legal/security sign-off still required.                                          |
| **D — Unfinished engineering**                               | Missing product code (UI, adapters, vault, journeys). **Never** label D work as “awaiting credentials.”           |

**Corrections:** Hiring/Teams product shell = **A partial** (public product pages; auth `/app/*` entries; bottom-sidebar Switch product; Teams home; Time alias; My work vs Manage; personal Job Search via account menu; commercial Hiring-only/Teams-only SKUs = **B**/unresolved — see `docs/PRODUCT_ROUTE_MAP.md`). Hiring/team messaging adapters = **A partial** (repo + `0009` + attachment path `0012`; **no realtime**; live Storage bucket apply = **B**). Signup/OAuth = **D**. Swaps/extra hours = **A**. Durable notifications/audit outbox = **A partial**. Access-review UI = **A (demo)** / supabase resolve **B**. Sensitive-data vault engineering = **A (unit)** with live capture still gated (**D**); production KMS = **B**. Remaining `db()` journeys = **D** (`docs/PRODUCTION_ADAPTER_INVENTORY.md`).

---

## Requirement checklist (this pass)

| #   | Requirement                              | Implementation                                                                                                                                                              | Regression                                              | E2E / evidence                                  | External deps                            |
| --- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------- |
| 1   | Renew approval when payable hours change | `payable-time.ts` fingerprints inputs; `approval_revoked` + draft invalidation; reserved/finalised guarded                                                                  | `tests/unit/payable-time.test.ts`                       | Demo clock + approve + extend hours             | —                                        |
| 1b  | Exact-match draft + clock evidence       | Draft roster row promotes to `submitted` (not stuck on `unchanged_evidence`)                                                                                                | `payable-time.test.ts` exact-match case                 | Clock onto planned draft                        | —                                        |
| 2   | Clock-out retries complete timesheet     | `ensureClockOutTimesheet` on first write + idempotent resume                                                                                                                | `workforce-repo-attendance.test.ts` clock-out retry     | Interrupted sync + retry                        | —                                        |
| 2b  | Retry targets original session           | `completedSessionForClockOutEvent` / `completedIntervalForClockOutEvent`                                                                                                    | `attendance.test.ts`                                    | Older out after newer shift                     | —                                        |
| 2c  | Missing filter + corrections             | Timesheets Missing uses exceptions; corrections via WorkforceRepo (demo + supabase); migration `20261104000005`                                                             | `attendance-corrections-repo`, attendance exceptions    | Missing filter                                  | Apply migration 0005                     |
| 3   | Production auth/storage coherence        | Login uses Supabase Auth (no demo); attendance + employee portal reads via `listEmploymentsForUser` / repo / `loadOrganisationBrief`; demo guard kept                       | `workplace-production-reads`, `demo-store-guard`, RLS   | Needs supabase env for full prod e2e            | Supabase URL/anon/service                |
| 4   | Period-correct salary                    | `salary-period.ts` + calc `salaried_period`; action uses calculator                                                                                                         | `salary-period.test.ts`, payroll-salaried               | Pay-run prepare with salaried staff             | Pack sign-off (C)                        |
| 5   | Secure scheduled offboarding             | Repo jobs + claim RPC; `jobs/offboarding-runner.ts`; `POST /api/internal/offboarding/run`; action `processDueOffboardingJobs` refuses                                       | `offboarding.test.ts` (auth, early, cancel, concurrent) | Cron with `OFFBOARDING_JOB_SECRET`              | Job secret / cron                        |
| 5b  | Offboarding worker recovery              | `getJobsWorkforceRepo()` service-role only; `executionProgress` step resume; 5m lease + recover stuck `running`; migration `20261104000004_offboarding_worker_recovery.sql` | `offboarding-runner.test.ts` (22 with offboarding.test) | Partial fail then retry without browser cookies | Apply migration; cron secret             |
| 6   | Payroll dependency classification        | `docs/PAYROLL_DEPENDENCIES.md`                                                                                                                                              | —                                                       | —                                               | Provider credentials (B), validation (C) |
| 7   | UX journeys                              | Preserve nav; hydration fixes on shell                                                                                                                                      | Manual browser                                          | Demo employer/employee journeys                 | —                                        |
| 8   | Verification / handoff                   | Suite + typecheck + docs                                                                                                                                                    | See below                                               | Screenshots when browser run                    | —                                        |

---

## Defect remediation (prior + this pass)

| ID  | Defect                                                                                                                          | Evidence                                                                                                      | Status                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| A–H | Migration users→profiles, repo wire, domain align, offline sync, duplicate payable, salaried inclusion, offboarding revoke, RLS | Prior pass at `f3291fe`                                                                                       | **A — Pass** (demo)                     |
| 1   | Approved timesheet kept approval after hours change                                                                             | `mergeAttendanceOntoTimesheet` → `approval_revoked`                                                           | **A — Pass**                            |
| 2   | Clock-out retry skipped timesheet                                                                                               | Idempotent resume completes timesheet                                                                         | **A — Pass**                            |
| 3   | Mixed demo/prod reads                                                                                                           | Login + attendance lookup + portal core reads migrated; corrections/messaging/signup/shifts self-read still D | **A partial / D**                       |
| 4   | Weekly salary used for any period                                                                                               | Period calculator                                                                                             | **A — Pass** (supported freqs)          |
| 5   | Unprotected `processDueOffboardingJobs` + demo-only jobs                                                                        | Protected runner + API; durable repo jobs                                                                     | **A — Pass** (demo claim; supabase RPC) |
| 6   | Payroll deps unclear                                                                                                            | `PAYROLL_DEPENDENCIES.md`                                                                                     | **Documented**                          |

---

## Critical gates

| Gate                                         | Evidence                                                  | Bucket | Status                                                      |
| -------------------------------------------- | --------------------------------------------------------- | ------ | ----------------------------------------------------------- |
| Durable storage without silent demo fallback | `getWorkforceRepo`, demo store `forbidden` under supabase | A / D  | **Partial** — guard enforced; not all pages/actions on repo |
| Production auth bridge                       | `getSessionUser` → Supabase Auth when mode=supabase       | A / B  | **Implemented**; needs live supabase project                |
| Attendance + offline recovery                | attendance actions + offline queue                        | A      | Pass (demo)                                                 |
| Payable-time integrity on change             | approval revoke + reserved/finalised                      | A      | Pass                                                        |
| Scheduled access revocation                  | internal API + claim + idempotent terminate               | A / B  | Pass demo; cron secret required in prod                     |
| Native calc + provisional packs              | rule-packs + validation docs                              | C      | Live blocked                                                |
| Sandbox payment + STP/super                  | sandbox adapters                                          | B      | Sandbox only                                                |
| Tenant RLS                                   | `tests/integration/supabase-rls.test.ts`                  | A      | Pass                                                        |
| No live money / STP in tests                 | Sandbox flags                                             | A      | Pass                                                        |

**Not production-ready** while: production auth/storage cutover incomplete for all surfaces, payable integrity must stay green, scheduled revocation must be cron-wired, and payroll verification (C) remains open.

---

## Exact remaining dependencies

### Credentials / configuration (Bucket B)

1. `APP_DATA_MODE=supabase` + URL + anon + service role
2. Live Supabase Auth users/orgs seeded for Workplace
3. `OFFBOARDING_JOB_SECRET` (or `CRON_SECRET`) + scheduler hitting `/api/internal/offboarding/run` and `/api/internal/notifications/run`
4. `EMAIL_*` for invitation delivery (notifications stay `in_app_created` / `blocked_no_provider` until a real outbound adapter accepts mail — never claim delivered)
5. Live payment / STP SSP / super clearing-house credentials
6. Vault production KMS (`VAULT_KEK_PROVIDER=aws_kms` + key id + IAM) — env KEK is test-only

### Independent verification (Bucket C)

1. Fair Work / payroll specialist sign-off (`docs/payroll-validation/`)
2. Promote packs from `pending_review`
3. Real PAYG schedules replacing synthetic withholding
4. _(After vault engineering)_ Independent security/privacy review of encrypted TFN/bank vault

### Remaining engineering (Bucket D)

1. Messaging **A partial**: `getMessagingRepo()` + `0009` + attachment Storage/DB path `0012` + notify/audit via outbox `0013` (`emitNotification`) + messages-page clarifications/invitations; session/revoked denial unit tests; live bucket apply = **B**; **no realtime** (refresh/poll only) — browser evidence via MCP when Playwright browsers missing

2. Signup / hiring / offers **A partial**: password signup + OAuth finish via `account-bootstrap` + migration `0014` profile trigger; `getHiringRepo()` for apply/clarify/interview/invite/discovery; offer→synthetic contract→onboarding via workforce repo (workplace IDs + pay rules). Remaining D: job CRUD UI under supabase, shortlists, some candidate settings, matching-run/usage counters; OAuth provider + live RLS = **B**

3. Playwright / browser e2e (messaging journeys, access review, supabase mode)
4. Supported `salary_and_overtime` or keep hard-reject
5. Shared request tracker + roster/leave/terms/offboarding What changes? UI wired with fingerprint revalidation; swaps/extra-hours source records **A** via repo; durable notify/audit/outbox **A partial** (migration `0013`, cron `/api/internal/notifications/run`; workplace swaps/XH/leave/attendance/roster-publish/access-review/offboarding and offer/contract/onboarding paths wired); **What changes? pay-run feeds under supabase still D**; leave/roster **records** still demo-bound in places
6. Record-linked enquiry: demo full; supabase timesheet/shift/correction via repo (**A partial**); payslip enquiry + browser journey still D

7. Sensitive-data vault: schema/API/masks/audit shipped (unit) + migration `0011` (not applied live); live UI capture still gated (**D**); KMS + retention jobs = **B**; independent review = **C** after KMS — see `docs/SENSITIVE_DATA_VAULT.md`
8. Production adapters per `docs/PRODUCTION_ADAPTER_INVENTORY.md` (hiring, team, messaging, payslips, …) — swaps/extra hours **A**
9. Access-review Supabase list/reconcile/resolve adapters shipped + migration `0010`; custom permission-set CRUD still demo; live apply/RLS exercise = B  
   Apply through `20261104000010_access_review_resolution_columns.sql` (after 0007–0009).
10. Authoritative shared records competing-copy risks — `docs/SOURCE_OF_TRUTH.md`

### Automated evidence (latest local)

- Unit suite: **660** passing (`vitest run`, 2026-11-04; 85 files) — prior “659”/“647” superseded  
- Typecheck: clean (`tsc --noEmit`) after duplicate offer-card typo removal + `OrgMember.title` fixture fix  

- Browser (demo, 2026-11-04): Maya→Jonah hiring send; Jonah inbox unread + open + reply “Sent just now”; Maya sees reply + read receipt; evidence `docs/evidence/candidate-hiring-chat-reply.png`, `docs/evidence/employer-hiring-chat-roundtrip.png`
- Access-review demo: passcode unlock → apply proposed on Full access → `accepted_proposed` / no pending; evidence `docs/evidence/access-review-resolved.png` (card had no members — session-deny e2e still open)
- Request tracker empty-state + workplace search placeholder; evidence `docs/evidence/employer-request-tracker.png`
- **Demo operating cycle (demo A, not production A) — 2026-11-04 browser:**  
  - **Demonstrated:** vacancy (`cycle-01-vacancy-flagship.png`); discover/invite UI (`cycle-02-talent-discover-flagship.png`, `cycle-02b-invite-sent.png` duplicate-apply guard, `cycle-02c-invitations-list.png`); application + clarification ask/answer (`cycle-03-application-clarification-jonah.png`, `cycle-04-clarification-waiting-jonah.png`, `cycle-04-clarification-answered.png`, `cycle-04b-clarification-answered-employer.png` — Jonah answered Sat 8 PM → `true`); interviews (`cycle-05-interviews.png`); Hybe invitation accepted + onboarding/employment (`cycle-08-employment-onboarding-jonah.png`, `cycle-05-employee-onboarding.png`); synthetic contract sign UI (`cycle-07-accepted-terms-contract-sign.png`); attendance clock UI (`employee-home-clock.png`); timesheet missing-punch exceptions (`cycle-11-timesheets-exceptions.png`); prepare-pay UI with STP/bank blocked (`cycle-12-prepare-pay-runs.png`, `cycle-11-payroll-overview.png`); employee pay visibility empty-state (`cycle-13-employee-pay-visibility.png`); access-review already resolved; hiring messaging prior.  
  - **Also this pass:** Northwind Flagship **interview proposed** Fri 6 Nov (`cycle-05b-interview-proposed-flagship.png`); **offer issued** revision 1 A$32/hr start 17 Nov (`cycle-08-offer-issued-flagship.png`); Jonah **accepted** (`cycle-08b-offer-accepted-jonah.png`, employer shows `accepted` + Issue contract / Start onboarding — `cycle-08c-offer-accepted-employer.png`). Offer UI mounted on candidate review; notify/audit durable.
  - **Continued (same day):** workplace-confirm Start onboarding created Northwind emp (`cycle-08d-northwind-employment-jonah.png`, A$32/hr, Sydney CBD, start 17 Nov); Move to Current → active; published Sat 21 Nov Flagship shift + proposed Jonah eligible_full (`cycle-09b-flagship-shift-jonah-proposed.png`); Jonah accepted (`cycle-09c-jonah-accepted-flagship-shift.png`, status `accepted` waiting employer confirm). Handoff UX: conflict overwrite confirm + single-workplace `[workplace:id]` confirm; availability/rulesVerified backfill on team Save; demo persona menu object `{ persona }` + prepare-pay FormData dates.
  - **Continued (cover → pay):** Maya confirmed Flagship cover (`cycle-10-jonah-cover-confirmed.png`, `asn_e5875fa2` confirmed / fully covered; auto draft timesheet from roster); approved weekly hours (`cycle-11-jonah-timesheet-approved.png`, 8h approved Unrostered + draft From roster retained); passcode unlock → Prepare pay 16–22 Nov (`cycle-12-jonah-pay-run-prepared.png`, wages $320 / tax $48 / super $38.40 / net $272, status Calculated synthetic); Jonah Pay shows period **calculated** (`cycle-13-jonah-pay-visibility-calculated.png`) — payslips still await finalise (different approver; payment blocked).
  - **Record enquiry (demo A):** Jonah opened timesheet-linked team chat (`cycle-14-enquiry-jonah-timesheet.png` — card + Open record/Return + send); Maya replied without changing approval (`cycle-14b-enquiry-maya-reply.png`). Chat explicitly non-approving.
  - **Leave (demo A):** Jonah requested annual leave 24 Nov (`cycle-15-jonah-leave-pending.png` — tracker pending + amend/withdraw); Maya Approve → What changes? (`wc_57613c00_3`, people/requests/notifications) → Confirm (`decideLeave(..., true, fingerprint)` — `cycle-15b-leave-approved-what-changes.png`). Swap browser still open; Nov 7 gap has “Request these hours”.
  - **Partial / unfinished this pass:** Swap/extra-hours browser approve; access-review open-session deny e2e; live clock-punch path (roster confirm → timesheet used instead); finalise by second approver → payslip. Enquiry bad id → unavailable (`cycle-14-enquiry-unavailable.png`).
  - **Engineering D (not config):** signup/OAuth job CRUD gaps; payslip enquiry adapter. **Config B:** live Supabase/Storage/cron/email/KMS/payment providers. **C:** Fair Work pack sign-off.
- **Migration schema exercise (isolated PGlite `@electric-sql/pglite@0.5.8` + citext + auth/storage stubs) — 2026-11-04:**
  - DB used: **PGlite only** (no live Supabase project). Harness stubs `auth.users` (`id`, `email`, `raw_user_meta_data`) + `storage.buckets` so `0012` bucket insert and `0014` profile bootstrap trigger are exercisable.
  - Files: `tests/integration/migrations-0008-0013.test.ts` (**15/15**) + `tests/integration/supabase-rls.test.ts` (**28/28**); combined **43/43** (`vitest run` those two files).
  - Sequence tested (unique 14-char prefixes, sort order): full `supabase/migrations/` through `0014` — `0012_chat_attachments_storage` → `0013_durable_notifications` → `0014_hiring_onboarding_adapter`.
  - Fresh DB: apply every migration in sort order; assert 0008–0014 ordering, access-review FK, swap/XH RPCs+grants, messaging indexes, vault (no plaintext secret cols), `chat-attachments` bucket + `chat_attachment_objects` RLS/revokes, notification durable cols + `notification_outbox` FKs/RLS, `claim_notification_outbox(integer, timestamptz)` / `resolve_notification_source(text)` **service_role only**.
  - Upgrade paths: (1) through `0007` → seed (legacy swap `pending`) → `0008`–`0014` (swap remap + outbox claim/resolve); (2) through `0011` → seed post-0008 FKs → `0012`–`0014` (bucket + outbox idempotency + claim).
  - Failures/fixes this pass:
    - Dual `20261104000012_*` collision (`chat_attachments_storage` + `hiring_onboarding_adapter`) → **forward renumber** hiring to `0014` (kept `0012`/`0013` names).
    - `0014` trigger `handle_new_auth_user` needs `auth.users.email` / `raw_user_meta_data` → expanded PGlite stub; fixture profile inserts use `ON CONFLICT (id) DO UPDATE`.
    - Prior: `0008` drops `shift_swap_requests_status_check` before `pending→requested` (upgrade check `23514`).
  - Remaining unexecuted checks (**not** proven here): live hosted Supabase migrate apply; real Supabase Storage API / bucket policies in a project (**B** — stub only validates `storage.buckets` insert + DB fallback table); Storage download path e2e; notification email provider acceptance; cron runner against hosted DB.
  - Classification: schema exercise **A (PGlite)** for migrations through `0014` incl. `0012`/`0013`; live project apply + Storage credentials remain **B**.
- Access-review supabase adapters + migration `0010`
- Messaging `getMessagingRepo()` + migration `0009` (A partial; no realtime claim)
- Record-enquiry: supabase workforce subjects for timesheet/shift/correction (payslip still D)

### Next-stage requirement tracker (summary)

| Area                 | Behaviour now                                                                                                                     | Remaining eng                                                     | Config (B)               | Indep. (C) | Auto evidence                           | DB evidence     | Browser                                                                                             | Next                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------ | ---------- | --------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Migrations 0001–0014 | Unique prefixes; PGlite fresh + upgrade-from-0007 + from-0011                                                                     | Live hosted apply                                                 | Live apply + Storage     | —          | migrations-0008-0013 + RLS (43/43)      | PGlite A        | —                                                                                                   | Apply on project (B)                            |
| Access review        | Demo UI + supabase list/resolve; demo apply proposed → accepted_proposed; unit proves member loses removed perm via resolveAccess | Open-session HTTP deny e2e; custom set CRUD                       | Live DB                  | —          | unit (incl. effective deny) + RLS + mig | resolve columns | Demo resolve (`docs/evidence/access-review-resolved.png`)                                           | Open-session deny e2e                           |
| Messaging            | Repo + 0009 + demo both-sided send/receive                                                                                        | Supabase Storage bucket live apply; revoke-access e2e; mobile IME | Bucket/creds (0012)      | —          | unit + mig                              | schema + 0012   | Demo Maya↔Jonah send/receive + unread + mark-read (`docs/evidence/candidate-hiring-chat-reply.png`) | Complete remaining browser matrix + Storage B   |
| Swaps/XH             | Repo + atomic RPC + durable notify                                                                                                | Live apply 0008/0013                                              | Apply 0008/0013          | —          | unit + mig RPC + outbox unit            | atomic approve  | —                                                                                                   | Hosted apply                                    |
| Signup/hiring        | Login A; signup/OAuth bootstrap A; hiring+offers/onboarding A partial; candidate-review offer UI wired                            | Job CRUD pages; shortlists; usage counters                        | Auth providers + live DB | —          | hiring-onboarding-repo unit             | `0014` schema   | Demo cycle: vacancy→clarify→interview; Hybe onboarding (`docs/evidence/cycle-*`)                    | Live offer→accept→contract→onboarding smoke (B) |
| Vault                | Unit eng; capture gated                                                                                                           | Live capture; KMS                                                 | KMS                      | After KMS  | 13 vault + mig                          | 0011 schema     | —                                                                                                   | Keep gated                                      |
| Enquiry              | Demo + supabase subjects                                                                                                          | Payslip; chat card e2e with real aboutId                          | —                        | —          | unit                                    | —               | Unavailable card (`cycle-14-enquiry-unavailable.png`) when aboutId invalid                          | Payslip adapter + happy-path browser            |
| Notifications        | Workplace + offer/contract/onboarding outbox A partial                                                                            | Remaining hiring/cover/pay-run notify; email provider             | Provider + live 0013     | —          | outbox unit + mig RPC                   | 0013 PGlite A   | —                                                                                                   | Remaining call sites + provider                 |

### Access migration (required ops)

Apply `20261104000006`, `20261104000007_permission_set_reconciliation_and_payroll_presets.sql`, and `20261104000010_access_review_resolution_columns.sql` (0008 swaps/extra hours, 0009 messaging persistence are separate).  
**0006 alone does not correct saved permission sets.** 0007 reconciles untouched historical built-ins, queues ambiguous customisations for owner review, and creates payroll operator/approver/desk presets. 0010 adds resolution audit columns (`resolved_by`, note, alternative set, fingerprint) and reassign/dismiss statuses. Demo: `ensureBuiltInSets` / `runAccessReconciliation`. Supabase: same actions via `src/server/db/access-review.ts`.

---

## How to enable supabase mode

1. Apply all migrations through `20261104000007_permission_set_reconciliation_and_payroll_presets.sql` (includes 0004–0006).
2. Set env vars; boot fails closed if incomplete.
3. Prefer `getWorkforceRepo()` / `loadOrgWorkforce()` for workforce reads.
4. Schedule: `POST /api/internal/offboarding/run` with `Authorization: Bearer $OFFBOARDING_JOB_SECRET`.

See `docs/ARCHITECTURE.md` and `docs/PAYROLL_DEPENDENCIES.md`.

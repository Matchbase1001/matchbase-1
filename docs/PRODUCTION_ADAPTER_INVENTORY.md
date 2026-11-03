# Production adapter inventory (demo `db()` callers)

Authoritative storage in production is Supabase via `getWorkforceRepo()` / Auth / RLS.  
`APP_DATA_MODE=supabase` must not fall back to the demo store (`StorageError(forbidden)`).

This inventory lists remaining `db()` concentration areas. **Status D = unfinished engineering** (not a credential excuse).

| Area | Example paths | Status | Notes |
| --- | --- | --- | --- |
| Auth login | `actions/auth.ts` | **A partial** | Login uses Supabase Auth; signup/OAuth/account creation still demo |
| Employee portal reads | `candidate/employee`, `queries/workplace` | **A partial** | Core employment/attendance/swaps/extra hours via repo; messaging/payslips/onboarding gated empty |
| Attendance + corrections | `actions/attendance`, workforce repo | **A** | Repo path for events/corrections/pay-run invalidate |
| Offboarding worker | `jobs/offboarding-runner`, `getJobsWorkforceRepo` | **A** | Service-role; lease recovery |
| Permission sets / access review | `actions/permission-sets`, `db/access-review` | **A demo / B supabase review** | Demo UI+resolve complete. Supabase: list/reconcile/resolve adapters + migration `0010` resolution columns; CRUD for custom sets still demo-bound. Live DB apply + RLS exercise = B |
| Team membership | `actions/team.ts` | **D** | Heavy `db()` |
| Marketplace / hiring | `actions/marketplace`, `queries/marketplace`, applications, interviews, jobs | **D** | Still demo store |
| Hiring + team messaging | `actions/chat`, `team-chat`, `getMessagingRepo()`, messaging dock | **A partial** | Demo + Supabase adapters share `MessagingRepo`; durable clientId idempotency, participant authz (recheck on every op), hiring message rows + `team_conversation_messages`, RLS migration `20261104000009_messaging_persistence.sql` (live apply needs project auth). Attachments authz-gated; local disk keys org-prefixed (not Supabase Storage bucket yet). Notify side-effects still demo-only. No realtime — pages refresh / poll via router. Candidate clarifications/invitations on messages page still demo-gated. |
| Swaps / extra hours | `schedule-ops`, `workforce` extra-hours, `WorkforceRepo`, roster/requests/My Job reads | **A** | Repo + RLS + atomic approve RPCs (`20261104000008`); demo/supabase equivalent; notifications/audit still demo-gated under supabase |
| Offers / contracts / onboarding tasks | `actions/workforce` offer paths | **D** for supabase writes | Domain handoff improved; storage still demo for hiring |
| Payslips / pay runs UI | payroll pages | **D** for full supabase | Calc/salary period A in demo |
| Notifications / audit | `services/audit` | **D** partial | |
| Billing | `services/billing` | **B/D** | Simulator vs Stripe |

## How to use

1. Prefer migrating a **journey** (read+write) onto repo/RLS together.  
2. Keep the demo-store guard; do not bypass with `db()` under supabase.  
3. After each cutover: unit + RLS integration + a production-mode smoke path.

Last updated: 2026-11-04 (messaging persistence + swaps/extra hours).

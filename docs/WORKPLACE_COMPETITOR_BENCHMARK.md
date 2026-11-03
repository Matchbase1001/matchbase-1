# Workplace competitor benchmark (task-based)

Researched against publicly documented product/help material for Xero, Deputy, Homebase, When I Work, Connecteam, 7shifts, Planday, Employment Hero, Rippling, and Tanda (2026). Distinguishes published claims from Matchbase-tested behaviour.

| Journey | Typical market pattern | Matchbase now | Scope decision |
| --- | --- | --- | --- |
| Schedule create/publish | Week grid, templates, copy week, publish with notifications | Week roster + templates/bulk/swaps; publish remains explicit | Keep; deepen conflict preview |
| Availability & leave | Employee self-serve + manager approve | Availability + leave + unexpected absence paths | Keep workplace-scoped; no silent job-search bleed |
| Attendance & corrections | Clock/break, exceptions, approvals | Clock/break + offline queue + corrections; planned ≠ worked ≠ paid | Keep; production repo path for punches |
| Swaps / cover | Request → peer → manager → atomic | Atomic swap/cover with eligibility checks | Keep; chat must not approve |
| Onboarding / offboarding | Invite, tasks, end-date access cut | CSV, invitations, guided offboarding with membership revoke + scheduled jobs | Keep access ≠ employment |
| Payroll prep / self-service | Period → calc → finalise → payslip | Native provisional packs; salaried without timesheets; sandbox payment/STP | Live wages gated on verification |
| Messaging / notifications | Thread + action inbox | Team chat + action/update/history notifications | Single workplace chat surface |
| Mobile convenience | Bottom nav employee tasks | Home · Schedule · Pay · Messages · More | Keep simpler than employer |
| Accessibility | Keyboard, labels, contrast | Existing system; continue hardening | No competitor branding copy |
| Error recovery | Offline queue, retries, clear status | Offline attendance recovery + idempotent ops | Never claim queued = saved |

**Deliberate non-goals:** broad AI feeds, performance scoring suites, generic task OS, copying another brand’s visual system.

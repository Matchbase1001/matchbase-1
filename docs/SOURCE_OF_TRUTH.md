# Authoritative shared records (R7)

One shared record per entity. Screens filter and project that record; they do not own copies. Adapters (`demo` store vs Supabase tables) are storage modes for the **same** domain shapes — not competing products.

Navigation constants (entity → table / module / screen): `src/lib/domain/source-of-truth.ts`.  
Domain types: `src/lib/domain/types.ts`, `src/lib/domain/workforce.ts`.  
Permissions: `src/lib/access/permissions.ts` (mirrored in SQL).

**Hard rules**

- Never silently rewrite historical payroll (`pay_runs` / `payslips` once finalised) or an accepted offer revision.
- Planned schedule ≠ attendance evidence ≠ approved payable time (`src/lib/workforce/payable-time.ts`).
- Corrections and re-issues create new rows or revisions; they do not mutate immutable evidence.

---

## Entity catalogue

| Entity | SoT (table / collection) | Domain / logic | Who may mutate | Key relationships | Transitions (validated) | Historical / snapshot | Screens (filtered views) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Person / account** | `profiles` (+ demo `users`); auth identity in Supabase Auth | `User` in `types.ts`; `src/server/auth/` | Self (profile fields); platform admin (platform role); signup flows create row | Links to `candidates.user_id`, `org_members.user_id`, `employees.user_id` | Account exists → optional candidate and/or memberships; never invent email delivery | Auth history is provider-owned; app audit via `audit_logs` | Login/signup; settings; admin aggregates |
| **Organisation / membership** | `organisations`, `org_members`, `org_invitations`, `org_workplaces`, `permission_sets` | `Organisation`, `OrgMember`, `Workplace`; `permissions.ts` | Owner/admin: `team:manage`, `settings:manage`, `locations:assign`; invitee accepts join | Member ≠ employee; ABN/legal on verified org only | Invite pending → accepted/revoked; last owner cannot leave; suspend blocks publish/outreach | Claim/verification evidence append-only; pending claims never set `organisations.abn` | `/employer/team`, `/employer/settings`, `/employer/account`, `/employer/verification`, join token |
| **Candidate / application** | `candidates`, `applications` (+ stage history, notes, documents, facts) | `Candidate`, `Application`; matching in `lib/matching/` | Candidate: own profile; employer: pipeline with `applications:*`; clarifications create facts with provenance | Application → job + candidate; facts carry evidence source | Stage moves via permissions; offer/hired need `applications:move_sensitive` | `application_stage_changes`; match cache keyed by requirements version | Marketplace, job pipeline, `/candidate/profile`, apply/status links |
| **Offer / accepted revision** | `offers` (`revision` unique per application) | `Offer` | `offers:issue` to draft/issue/withdraw; candidate accepts/declines current revision only | Offer → application, job; optional recruitment request; contract pins `offerRevision` | draft → issued → accepted \| declined \| withdrawn \| expired; accept requires matching revision | Accepted revision is frozen terms for that accept; later revisions do not rewrite prior accept | Hiring / My Job offers; contract issue against accepted revision |
| **Employment episode** | `employees` (unique per `source_offer_id` when set) | `Employee`; lifecycle `lib/workforce/employment-lifecycle.ts` | `employees:edit` / offboard / invite accept; candidate cannot grant employer access via employment | Links candidate/user/offer/invitation; one open card per person+org (dedupe) | pending → onboarding → active → inactive \| ended; offboarding case executes end | End date + termination reason; history kept (payslips, past assignments); `deleteEmployeeRecord` is demo-only destructive | `/employer/employees`, `/employer/payroll/employees`, `/candidate/employee` |
| **Role / manager / workplace / terms / pay arrangement** | On `employees` (`role_title`, `workplace_ids`, `hourly_rate_cents`, `pay_arrangement`, `conditions`, …); managers via `org_members` + roster perms; workplaces on org | `Employee`, `EmploymentConditions`, `PayrollProfile` | Employer `employees:edit` / `payroll:manage_data`; onboarding task `employment_terms` | Pay arrangement explicit — never infer salaried from missing rate | Rate/classification change bumps version → readiness fingerprint invalidates handoff/draft calc | Contract `content` + `contentHash` snapshot at issue; do not rewrite signed content | People card, payroll employee detail, onboarding tasks |
| **Availability / leave** | Candidate profile `availability`; employment may mirror; leave on `employees.leave` (jsonb) | `WeeklyAvailability`, `LeaveRecord`; leave actions in `actions/workforce.ts` | Candidate updates profile availability; employer/employee request leave; `requests:approve` / payroll decide | Approved leave constrains roster; profile availability ≠ application facts unless shared | leave pending → approved \| declined; reported absence flagged | Do not invent paid balances; declined/pending never treat as approved time off | `/candidate/availability`, schedule builder, `/employer/payroll/leave`, My Job |
| **Shift demand / assignment** | `shift_demands`, `shift_assignments` | `ShiftDemand`, `ShiftAssignment`; planner/roster modules | `roster:edit` draft; `roster:publish` publish; worker accept/decline assignment; manager confirm/withdraw | Assignment → demand + employee; templates copy structure only | demand draft → published → completed \| cancelled; assignment proposed → accepted → confirmed \| declined \| withdrawn | Published schedule notifies workers; edits after publish notify — do not invent acceptance | `/employer/roster`, My Job schedule tab |
| **Attendance evidence** | `attendance_events` (append-only punches) | `AttendanceEvent`; `lib/workforce/attendance.ts` | Employee/kiosk clock with idempotent `clientOpId`; server sets `serverReceivedAt` | Optional link to assignment / workplace | Session FSM: not_started → clocked_in ↔ on_break → clocked_out | **Never mutate** punch rows; corrections are separate | Employee clock UI; timesheet evidence refs |
| **Canonical timesheet** | `timesheets` (one open payable row per assignment) | `Timesheet`; `payable-time.ts`, `timesheet-review.ts` | Create/submit: worker or `timesheets:create`; approve: `timesheets:approve` (not self) | Links assignment / attendance ids; `correctsTimesheetId` for linked corrections | draft → submitted → approved \| returned; payable input change on approved → submitted + `lastApprovalSnapshot` | Consumed by finalised pay run is locked; use correction entry | `/employer/payroll/timesheets`, My Job timesheets (`/employer/timesheets` redirects) |
| **Correction / approval** | `attendance_corrections`; timesheet status + snapshots; pay-run status | `AttendanceCorrection`; approve/return timesheet; pay-run approve | Correction request by worker; review by manager; timesheet/pay-run approvers per permission | Correction may point at events and/or timesheet | correction pending → approved \| rejected; approved correction applies via new/updated **payable** row, not by rewriting punches | Approval snapshot on timesheet is evidence of prior approval only | Timesheet review detail, correction queues, notifications |
| **Payroll inputs / calc / pay run / payslip** | Inputs: approved timesheets + employment pay fields + `payroll_profiles` + `rule_packs`; outputs: `pay_runs`, `payslips` | `lib/payroll/calc.ts`, readiness `lib/workforce/readiness.ts` | `payroll:calculate` / `approve` / `manage_data`; live wages gated by reviewed packs | Pay run `inputSnapshot` + `inputFingerprints`; payslip unique per run+employee | draft → calculated → approved → finalised \| needs_recalculation \| reversed \| cancelled | Finalised lines are historical; input change invalidates **draft/approved** runs — never silent rewrite of finalised | `/employer/payroll/*`, history, employee payslip views |
| **Payment / STP / super** | `aba_exports`, `payment_submissions`, `stp_submissions`, `super_sandbox_submissions`; `pay_runs.super_payment` | Domain types in `workforce.ts`; see `PAYROLL_DEPENDENCIES.md` | `payroll:export_aba` / report flows; sandbox only until credentials | Each submission idempotent per key; STP correction supersedes prior rejection | Export ≠ paid; submission queued → … → settled/accepted/rejected | Provider refs retained; never invent live ATO/bank settlement | Payroll STP/super/payment pages |
| **Conversation / notification / request** | Hiring: `conversations` + messages; Workplace: `team_conversations` (demo `teamConversations`); `notifications`; requests: leave/swap/extra-hours/recruitment tables or embedded leave | `Conversation` vs `TeamConversation`; `Notification` | Parties to the room; notifications mark-read by owner; request submit/approve per type | Team chat authorised by employment/membership — **not** by candidate/application access | Request statuses per type; resolved items leave action queues (`actionRequired` cleared) | Messages may edit/unsend with timestamps; notifications are not the SoT for the underlying record | `/employer/messages`, `/employer/messages/team`, `/candidate/messages`, notification inboxes, `/employer/requests` |

---

## Propagation rules

| Trigger | Effect | Must not |
| --- | --- | --- |
| **Accepted offer terms** | Seed employment draft / onboarding (`startOnboarding`): role, types, start, initial rate from offer; idempotent on `sourceOfferId` | Rewrite the accepted offer revision; create a second People card for the same open employment |
| **Onboarding readiness** | Reviewed tasks + signed contract + payroll profile + handoff fingerprint → schedule/payroll eligibility (`computeReadiness`) | Treat missing pay arrangement as salaried; roster/pay as if ready while blockers exist |
| **Approved leave** | Blocks / soft-blocks availability and shift fit in planner; My Job “on leave” copy | Treat pending/declined leave as approved; invent leave balances |
| **Published schedule** | Workers see assignments; notifications (`shift` / `roster`) | Auto-confirm acceptance; mutate historical completed demands silently |
| **Actual vs planned** | Attendance and roster converge on **one** open timesheet per assignment (`mergeAttendanceOntoTimesheet`) | Create a second payable copy of the same work; mutate punch evidence |
| **Payable change** | Approved timesheet with changed inputs → re-submit + approval snapshot; reserved draft pay run → `needs_recalculation` | Keep stale approval as current; rewrite consumed/finalised pay |
| **Resolved requests** | Leave/swap/extra-hours/recruitment leave pending queues; notifications lose `actionRequired` | Keep acting on withdrawn/expired requests as open |
| **Ended employment** | Revoke active workplace actions / team chat eligibility; keep historical payslips, past shifts, documents (`canUseActiveWorkplaceActions`) | Delete history by default; silently keep employment-linked org access unless `retainOrgMembership` |

---

## Screen → single-record map (quick)

| UI surface | Reads / writes |
| --- | --- |
| My Team / People / payroll employee | One `employees` row (+ related profile/tasks) |
| Schedule / roster | `shift_demands` + `shift_assignments` for the org/week |
| Timesheet review | `timesheets` (+ attendance ids as evidence) |
| Pay runs / history / payslips | `pay_runs` / `payslips` |
| Candidate availability editor | `candidates.availability` (optional share into application facts; mirror onto live employments) |
| Leave pages | Entries in that employment’s `leave` array |
| Hiring chat vs team chat | `conversations` vs `teamConversations` — never interchange authorisation |
| Notifications | Pointers (`href`) into the SoT entity — not a second workflow state |

---

## Competing-copy risks (for later fix)

These are not new stores to invent; they are places where denormalisation or dual writes can drift.

| Risk | Paths | Note |
| --- | --- | --- |
| Offer rate → employment rate copy | `src/server/actions/workforce.ts` (`startOnboarding` sets `hourlyRateCents` from `offer.payRateCents`) | Initial seed only; later rate edits must not mutate accepted offer; document which is payroll SoT (`employees.hourly_rate_cents`) |
| Availability dual write | `src/server/actions/candidate.ts` (`updateAvailability` clones onto `employees` and optionally application facts) | Profile is intended SoT; application facts can diverge if not shared; employment mirror can stale if edited only on employee |
| Timesheet label denorm | `Timesheet.workplaceLabel` / `roleTitle` filled from shift/employee at write (`attendance.ts`, `workforce.ts`) | Display cache — shift/employee remain authoritative for live labels |
| Demand workplace label denorm | `ShiftDemand.workplaceLabel` vs `org_workplaces` | Prefer workplace id; label is convenience |
| Weekly grid replace | `saveWeeklyTimesheet` drops non-roster, unreserved week rows including possible attendance-sourced sheets | Can compete with attendance→timesheet convergence if both paths write the same week |
| SQL offers `terms` jsonb vs TS flat offer fields | `supabase/migrations/20261020000001_workforce_payroll.sql` vs `Offer` in `workforce.ts` | Adapter must map one shape — avoid storing two conflicting term blobs |
| Leave embedded jsonb | `employees.leave` (no `leave_records` table) | Fine as single array SoT; do not add a parallel leave table without migrating |
| Demo `deleteEmployeeRecord` | `workforce.ts` deletes timesheets/payslips | Violates “keep history” — demo-only; production should archive/end, not purge |
| Query paths still on `db()` | e.g. `src/server/queries/employer.ts`, `messaging-dock.ts`, parts of employee portal | Dual adapter risk until fully on `getWorkforceRepo()` / Supabase (Bucket D) |
| Hiring vs workplace messaging | `conversations` vs `teamConversations` | Correctly separate; risk is UI/auth accidentally mixing candidate access into team rooms |

See also: `docs/ARCHITECTURE.md` (adapters), `docs/DATABASE_SCHEMA.md`, `docs/PAYROLL_DEPENDENCIES.md`.

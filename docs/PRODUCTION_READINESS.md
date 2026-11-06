# Production readiness

Checked on 2026-11-05 against `afe0eb0b310e15e0ad44939883fc5f22c63c9992` plus uncommitted Stage A edits. This is a local engineering record. It is not a staging sign-off.

## Commands actually run

| Command | Result |
| --- | --- |
| `git rev-parse HEAD` | `afe0eb0b310e15e0ad44939883fc5f22c63c9992` on `main` |
| `npx tsc --noEmit` | Exit 0. The five `schedule-week-grid.tsx` hover errors are gone |
| `npx eslint` on the Stage A files | Exit 0 after moving drag refs out of render |
| `npx vitest run tests/unit/cover-baseline.test.ts tests/unit/workforce-diagnostics.test.ts tests/unit/workforce-invariants.test.ts` | 35 passed after the internal-first ranking change |
| `npx vitest run` | 686 passed, 16 failed, 702 total. Failures are listed below and were not introduced by the cover-plan change |
| `npm run build` | Not run |
| Playwright `tests/e2e/workforce-flow.spec.ts` | Not run. The spec still looks for a heading named Roster and for `missing 1` / `Fill these hours` on the week page. The page heading is now Schedule, and Fill these hours opens from a shift |
| Supabase / staging | Not run. Demo mode only |

Route types did not need a separate generate step. `tsc --noEmit` passed with the existing Next.js types.

## Pre-existing test failures

These failed in the full Vitest run and do not assert cover planning. They were not edited in Stage A.

- `tests/unit/employment-invitations.test.ts` — inviting `cand_sam` returns "Jonah Kim is already on your team (active)". The fixture assumes that person is not already employed.
- `tests/unit/hiring-onboarding-repo.test.ts` — `startOnboarding` returned `ok: false` for the seeded offer.
- `tests/unit/invitation-delivery.test.ts` — sending the invitation returned `ok: false` before the email-honesty assertions.
- `tests/unit/weekly-timesheet-permissions.test.ts` — `saveWeeklyTimesheet` returned `ok: false` on the first save.

`tests/unit/workforce-invariants.test.ts` needed a unique `candidateId` on its partial-cover employee. Duplicate-employee consolidation now removes a second open employment that reuses the seeded candidate, so `assignInternal` could not find that row. The scenario itself still checks proposal, acceptance, confirmation, and timesheet prefill.

## Stage A checkpoint

What changed:

- Cover plans subtract time a person already has as confirmed, accepted, or proposed. Withdrawn, declined, and cancelled time is ignored.
- Confirmed shortage stays separate from potential cover. The Ava 09:00–17:00 plus Ben 09:00–13:00 case stays at 12 worker-hours. One new 13:00–17:00 worker leaves 8.
- Approving a plan proposes only the extra intervals, refuses a stale shift revision, and does not insert a duplicate on retry.
- The schedule shows `Incomplete` when hourly rates are missing, and the shortage banner names confirmed hours separately from proposed hours.
- Confirmed interviews are labelled `Interview scheduled` while calendar sync is disconnected.

Files:

- `src/lib/workforce/planner.ts`
- `src/lib/workforce/coverage.ts`
- `src/server/actions/workforce.ts`
- `src/app/employer/roster/page.tsx`
- `src/components/workforce/actions.tsx`
- `src/components/workforce/schedule-week-grid.tsx`
- `src/app/employer/interviews/page.tsx`
- `tests/unit/cover-baseline.test.ts`
- `tests/unit/workforce-diagnostics.test.ts`
- `tests/unit/workforce-invariants.test.ts`
- `docs/IMPLEMENTATION_ROADMAP.md`

No migration was added.

Browser, demo, Hybe, week of 2026-11-02:

- Labour tile: `Known labour cost`, value `Incomplete`, detail `Missing 2 hourly rates · 24h not costed. Not approved pay.`
- Shortage banner includes `confirmed shortage` and `only proposed, not confirmed cover`.

Remaining defects:

- `getCoverPlan` and `approveCoverPlan` still read and write the demo store. They are not durable in Supabase mode.
- Full Vitest suite is not green.
- Production build and Playwright were not run.
- Stages B, C, and D are not started. Entitlements stay blocked on real Stripe price IDs.

## External items still required

Do not treat any of these as done because a local simulator exists.

- Supabase project with migrations applied, for restart and RLS checks.
- Email provider selection and credentials. Outbox delivery is not live.
- Payroll provider choice before a provider-specific adapter. Synthetic PAYG, sandbox STP, and sandbox super are not live lodgement or payment.
- Bank ABA acceptance before any payment file is treated as payable.
- Stripe price IDs and a policy for organisations that already have both products.
- Independent payroll review before live wage calculation.
- Vault KMS before TFN, bank, or super capture is unlocked.
- `OFFBOARDING_JOB_SECRET` or `CRON_SECRET` in the environment that runs the worker.

## Award slice, 2026-11-05

`npx tsc --noEmit` exit 0.

`npx vitest run tests/unit/award-breaks.test.ts tests/unit/pay-rate.test.ts` — 27 passed.

Browser, demo, signed in as Andy at Hybe: Ava Nguyen's employment tab saved MA000004 Retail Employee Level 1, part time, from 2026-07-01, and the page then read "No live minimum is attached." A new 09:00–17:00 shift for Ava showed "2 × 10 min paid rest · 30 min unpaid meal". An unassigned Store Manager shift showed that the job title was not used. No shift was saved.

Full Vitest, production build, Playwright, and Supabase were not re-run for this slice.

What this slice does:

- Shift breaks come from a confirmed MA000004 ordinary arrangement. Job title and industry do not select the award.
- A break plan that cannot place every required break is incomplete and is not saved.
- Roster confirmation does not copy planned breaks onto the timesheet as time taken.
- Pay selection refuses unreviewed catalogue rows, applies casual loading once, and keeps a higher agreed rate.
- Classification changes are effective-dated and idempotent. Higher duties are stored and not calculated.
- Migration `supabase/migrations/20261105000001_instrument_confirmation.sql` adds the columns. It has not been applied to a database.

What this slice does not do:

- It does not call the Fair Work Commission API. There is no credential and no invented endpoint.
- It does not finish portal parity, notification delivery, payroll export, or the rest of Phases 1–3.
- It does not make the major update complete.

## Access and destination slice, 2026-11-06

Local only. Not staging.

`npx tsc --noEmit` exit 0.

`npx vitest run tests/unit/award-breaks.test.ts tests/unit/pay-rate.test.ts tests/unit/today-tasks.test.ts tests/unit/work-portal.test.ts` — 34 passed.

What this slice does:

- My work opens for onboarding, pending, ended, and inactive employment. Workplace chat still requires an active employment.
- Pay policy and classification changes require `payroll:manage_data`. A future confirmation does not replace today's wage or an in-force arrangement.
- Break planning and rate selection ignore a confirmation before its effective date. Shift edits replan breaks. Copying a week does not copy the previous person's breaks onto an unassigned draft.
- Clocking offers a paid rest and an unpaid meal instead of one unpaid break.
- Teams search opens grouped people, shifts, and requests. Time & attendance stays on `/employer/time`. The requirement simulator opens on `/employer/simulator` in demo mode. Profile mounts CV upload and no longer links Message to the person's own inbox. Settings links Profile, not the dashboard.
- One understaffed shift is one Team overview task, linked with `shiftId`.

What this slice does not do:

- It does not finish UX-001 through UX-077. See `docs/UX_IMPLEMENTATION_MATRIX.md`.
- It does not move supported journeys off the demo store.
- Full Vitest, production build, Playwright, and Supabase were not re-run.

## Next step

Continue the matrix from the incomplete rows: four-workspace shell, All tools, the four homes, and then production reads that do not call `db()` or `wf()` when `APP_DATA_MODE=supabase`. Do not mark that work verified in staging from a demo run.

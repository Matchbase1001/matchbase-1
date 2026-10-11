# Implementation plan and checklist

Status key: `[x]` done and tested · `[~]` partly done or demo-adapter only · `[ ]` not started.

Verification at the time of writing: `npm run lint`, `npm run typecheck`, `npm test` (68 unit + integration tests, including RLS on PGlite), `npm run test:e2e` (15 Playwright tests) and `npm run build` all pass.

## Phase 1 — Foundation and UI

- [x] Next.js App Router project, TypeScript strict, ESLint, Prettier (Tailwind class sorting)
- [x] Precision Blue tokens, light + dark themes, reusable UI components (`docs/DESIGN_SYSTEM.md`)
- [x] Configurable branding (`src/config/brand.ts`)
- [x] Marketing site: home, features, for employers, for candidates, solutions, pricing, privacy, terms
- [x] Employer shell: navy collapsible sidebar, organisation switcher, global search, notifications, user menu
- [x] Candidate shell with simpler navigation, mobile-friendly
- [x] Database schema (`supabase/migrations`)
- [x] Demo mode with persona sign-in and seeded data: 5 organisations, 15 jobs, 421 candidate profiles plus applicant-only records, ~3,500 applications including a 2,400-application flagship job
- [x] Error boundaries and not-found pages

## Phase 2 — Core recruitment workflow

- [x] Organisation sign-up and team invitations with roles and job assignment
- [x] Job creation and editing, publish/pause/close
- [x] Requirements builder (essential/preferred, weights, typed specs) with fairness guard
- [x] Hosted application forms with conditional questions, private status link, document upload
- [x] Candidate profiles, availability editor, preferences
- [x] Apply with profile; withdraw application
- [x] CSV import with mapping, validation and duplicate detection
- [~] Imports run synchronously in the request (fine for demo sizes; needs a background job for very large files)
- [x] Candidate list with server-side filtering and pagination (50 per page), compare view (2–4 candidates)
- [x] Pipeline stages, bulk moves, notes, shortlists, CSV export
- [~] Saved filters: filters live in the URL (bookmarkable/shareable); named saved filters exist in the schema but have no UI yet
- [x] Interviews: scheduling, candidate confirm/reschedule, feedback, `.ics` download (no calendar integration)

## Phase 3 — Matching intelligence

- [x] Deterministic two-stage engine with per-criterion explanations and evidence provenance
- [x] Unknown ≠ failure; insufficient-information outcome
- [x] Missing Information Autopilot: targeted questions, no duplicates, candidate limits, re-evaluation on answer
- [x] Recalculation on requirement change (versioned) and on new answers (per-job cache epochs, matching-run log)
- [x] Human overrides with reason, audited; no automated rejection
- [x] Information freshness flags (old availability/salary marked "needs confirmation")
- [~] Rule-based resume suggestions from pasted text (no file parsing, no AI — labelled)
- [ ] Automatic clarification reminders (setting exists; the UI says reminders are not running)

## Phase 4 — Differentiating features

- [x] What-if Simulator: requirement levers, eligibility deltas, restricting-requirement analysis, saved scenarios, separate permission-checked apply
- [x] Workforce Puzzle: staffing plans, heuristic solver, alternative combinations, coverage gaps, compliance caveat, saved options
- [x] Two-way fit for candidates (pay, location, hours, arrangement)
- [x] Talent marketplace: opt-in, pause, hide organisations, anonymised previews, talent pools, invitations, view logging
- [x] Consent history, data export, deletion request

## Phase 5 — Commercialisation

- [x] Plan catalogue and server-side entitlement/limit enforcement (features, active jobs, applications, seats)
- [x] Billing page: usage, plan comparison, invoices, downgrade warnings
- [x] Simulated billing in demo mode (labelled)
- [~] Stripe Checkout, Customer Portal and signed webhooks — implemented, not yet exercised against a Stripe account
- [x] Team management and role permissions (owner, admin, recruiter, hiring manager)
- [x] Analytics with CSV export
- [x] Platform admin overview (aggregates only)

## Phase 6 — Production hardening

- [x] Postgres RLS, column grants and integrity triggers, tested on PGlite
- [x] Security headers (no CSP yet), upload validation, rate limits, signed tokens, audit and data-access logs
- [x] Unit, integration and Playwright tests for the critical flows and access control
- [~] Accessibility: AA contrast measured and fixed for text; labelled controls, focus states, reduced motion. Manual screen-reader audit and input-border contrast decision outstanding
- [ ] **Supabase runtime adapter** (data access, Supabase Auth, Storage) — `APP_DATA_MODE=supabase` fails fast until done
- [ ] Shared-store rate limiting and webhook idempotency
- [ ] Email provider (invitations, status links, reminders), email verification, password reset
- [ ] Content-Security-Policy
- [ ] Deletion-request processing and retention schedules
- [ ] Upload malware scanning
- [ ] Monitoring, error tracking, alerting
- [ ] Deployment guide (Vercel + Supabase), backups, environment promotion
- [ ] Background workers for matching on very large jobs (persisted `match_results`)
- [ ] External security review and legal review of fairness and privacy wording

## Decisions log

| Decision                                              | Reason                                                                                                                                                                                           |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Local demo adapter first, Supabase schema in parallel | Supabase credentials weren't available; every feature needed real behaviour rather than mocks. The schema and RLS were written and tested so the adapter swap doesn't change the security model. |
| Deterministic matching, no LLM                        | Explainability, auditability and fairness; no hidden signals. AI can later assist with extraction behind the same evidence-provenance model.                                                     |
| Heuristic workforce solver behind an interface        | Transparent and fast; replaceable by a MIP/CP solver.                                                                                                                                            |
| Mock billing restricted to demo mode                  | Demonstrates plan gating without pretending payments happened.                                                                                                                                   |
| Geist over Inter                                      | Both allowed by the brief; Geist has better density in tables.                                                                                                                                   |
| Minimal colour adjustments for AA                     | Three brief pairs measured below 4.5:1; adjusted text tokens by ~1 RGB step, kept all fills exact.                                                                                               |
| Initial pricing and limits are hypotheses             | Not validated; stored as data so they can change without code.                                                                                                                                   |

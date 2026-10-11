# Product requirements

## Problem

High-volume employers (retail, hospitality, health, logistics, education) receive hundreds or thousands of applications per vacancy. Reading every resume is impractical, keyword filters silently reject people over missing or ambiguously worded information, and candidates rarely learn why they weren't progressed.

## Product

Matchbase has two modes that share one data model.

**Mode A — Recruitment intelligence (employer-first, useful with zero marketplace liquidity).**
Employers publish jobs with structured essential and preferred requirements, collect applications through hosted forms or CSV import, and get deterministic, explainable match results. Missing information becomes a targeted question to the candidate instead of a rejection.

**Mode B — Two-sided marketplace (candidate opt-in only).**
Candidates with a profile can choose to be discoverable. Employers on eligible plans see anonymised previews and can invite candidates to apply. Contact details are never revealed without the candidate accepting.

## Users and roles

| Role                   | Can                                                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform administrator | See platform-level aggregates and operational data. No default access to candidate records.                                                                               |
| Organisation owner     | Everything in the organisation, including billing, team and settings.                                                                                                     |
| Admin                  | Everything except billing.                                                                                                                                                |
| Recruiter              | Jobs, applications, clarifications, interviews, imports, exports, marketplace. Cannot manage team, billing, settings or apply simulator scenarios to live jobs.           |
| Hiring manager         | Only jobs they are assigned to: view and move applications (not into offer/hired), notes, interview feedback, run (not apply) simulations and workforce plans, analytics. |
| Candidate              | Own profile, applications, clarifications, invitations, availability, privacy and consent controls.                                                                       |

The authoritative permission map is `src/server/auth/permissions.ts`, mirrored in SQL (`app.role_permissions`) and checked for parity by a unit test.

## Core capabilities

1. **Jobs and requirements builder.** Essential vs preferred criteria with typed specs: yes/no, single and multiple choice (e.g. skills), numeric (e.g. years of experience), date (e.g. start date), time range, weekly availability, location radius, text keywords, qualification/licence (optionally current, optionally with evidence), document and salary range. Preferred criteria carry weights. A fairness guard blocks criteria and questions that target protected characteristics or obvious proxies, and steers nationality filters toward lawful work authorisation.
2. **Hosted application forms** with conditional questions, private document upload and a private status link for applicants without an account.
3. **CSV import** with column mapping, row validation and duplicate detection.
4. **Deterministic matching.** Stage 1 evaluates each essential (`met`, `partial`, `not_met`, `unknown`, `needs_review`) and rolls them up to `meets`, `does_not_meet`, `insufficient_info` or `needs_review`; unknown is never treated as failure. Stage 2 scores only the employer's preferred criteria by weight. Every criterion carries an explanation and an evidence source (`self_reported`, `resume_extracted`, `clarification`, `evidence_uploaded`, `employer_confirmed`). `verified` exists in the type but nothing in this build sets it, because no verification process is implemented.
5. **Missing Information Autopilot.** Generates targeted questions for unknown requirements, never repeats a pending or answered question, respects candidate limits, and re-evaluates on answer. Answers are recorded as self-reported.
6. **Shortlists, pipeline, notes, overrides.** Recruiters make decisions; the system never auto-rejects. Overrides require a reason and are audited. Offer and hired stages need an elevated permission.
7. **Interviews** with candidate confirmation / reschedule requests, feedback, and `.ics` download.
8. **What-if Simulator.** Preview the effect of requirement changes on eligibility and identify the requirements restricting the pool. Saving a scenario never changes the live job; applying is a separate audited action.
9. **Workforce Puzzle.** Choose a set of candidates that covers required shifts within budget and hour limits; compare alternatives. Results always state coverage gaps and that costs and compliance must be verified. An infeasible plan is never presented as compliant.
10. **Two-way fit** for candidates: how a job matches their own preferences (pay, location, hours, arrangement), explained per dimension.
11. **Talent marketplace** (opt-in): anonymised previews, talent pools, invitations, per-organisation hiding, pause, and a candidate-visible log of profile views.
12. **Analytics** with CSV export, computed from the organisation's own data.
13. **Billing** with plan entitlements enforced on the server (Free, Growth, Business, Enterprise). Prices and limits in `src/lib/billing/plans.ts` are initial hypotheses, not validated pricing.
14. **Team management** with invitations, roles and job assignment for hiring managers.
15. **Candidate privacy:** consent history, data export, deletion request, marketplace controls.

## Principles (non-negotiable)

- AI and automation assist; people decide. No autonomous rejection.
- Unknown information is not failure. Missing facts are asked for, never fabricated or inferred.
- No protected characteristics, no inference of personal traits from resumes, no blanket nationality filters.
- Nothing is labelled "verified" unless a verification process actually happened.
- Applying to one employer never makes a candidate discoverable by others.
- Contact details are not shared or sold without the candidate's permission. Candidates are never charged for applying or creating a profile.
- Simulated, mocked and demo activity is labelled as such. No claims about time savings or hiring outcomes.
- Access control is enforced on the server and in the database, never by hiding UI.

## Non-goals for this build

- Live AI resume parsing or AI-written candidate assessments.
- Background checks or credential verification services.
- Job-board multiposting and ATS integrations.
- Award/labour-law modelling beyond max hours and minimum rest.
- Email/SMS delivery and calendar integrations (interfaces and labels exist; providers are not wired).

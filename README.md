# Matchbase

Recruitment intelligence and two-sided workforce matching. Employers turn high-volume applications into explainable shortlists; candidates apply once, answer short follow-up questions instead of being silently rejected, and decide whether other employers can discover them.

All branding (name, two-tone wordmark, legal name) is read from `src/config/brand.ts` and can be overridden with `NEXT_PUBLIC_BRAND_*` variables. The logo mark lives in `src/components/brand/logo.tsx`.

> **Status: working product slice on local demo data — not production-ready.** The Supabase schema and row-level security are written and tested, but the runtime still serves data from a local JSON-backed adapter. Billing is simulated unless Stripe keys are set. No email provider or AI model is called. See [What is real and what is simulated](#what-is-real-and-what-is-simulated).

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
```

Open `/login` and pick a demo persona. No setup or credentials are needed; demo data is generated on first run and stored in `.data/demo-state.json`.

| Persona       | Role                             | Lands on                                      |
| ------------- | -------------------------------- | --------------------------------------------- |
| Maya Chen     | Owner, Northwind (Business plan) | Employer dashboard                            |
| Daniel Okafor | Recruiter, Northwind             | Employer dashboard                            |
| Priya Raman   | Hiring manager, Northwind        | Only the jobs she's assigned to               |
| Sam Rivera    | Candidate                        | Candidate dashboard                           |
| Alex Morgan   | Platform administrator           | `/admin` (aggregates only, no candidate data) |

Seeded demo accounts also accept email + password sign-in with the password `matchbase-demo` (e.g. `maya@northwind.demo`). One-click persona sign-in is disabled outside demo mode.

Reset the demo data at any time with `npm run demo:reset`, or from **Settings → Reset demo data** as an organisation owner.

## Demo walkthrough

The 17-step flow from the product brief works end to end on demo data:

1. Sign in as **Maya Chen** → the dashboard shows active jobs, applicants meeting essentials, missing information, applicants ready for review and upcoming interviews.
2. Open **Jobs → Retail Team Member — Pitt Street Flagship** (≈2,400 applications).
3. Review applications: filter by essential outcome, preferred score, missing information or stage; open a candidate to see each requirement's result, evidence source and explanation.
4. Edit the job's requirements (e.g. relax an essential, change a preferred weight) — matching recalculates on save and the requirements version increments.
5. On **Sam Rivera's** application, use **Request clarification** for the requirement with unknown information.
6. Switch to **Sam Rivera** (`/login`) → **Messages** → answer the question.
7. Switch back to Maya → Sam's application now shows the answered requirement as self-reported evidence and the updated outcome.
8. Open **Simulator**: change a requirement and see how many applicants become eligible or ineligible and which single requirement is restricting the pool. Saving a scenario never changes the live job; applying one is a separate, permission-checked action.
9. Open **Workforce Puzzle**: generate a staffing recommendation for the flagship plan and compare the alternative hiring combinations side by side. Every result states coverage gaps and that costs and award/labour compliance need verification.

Automated coverage of this flow: `tests/e2e/demo-walkthrough.spec.ts`.

## Scripts

| Command              | What it does                                                             |
| -------------------- | ------------------------------------------------------------------------ |
| `npm run dev`        | Next.js dev server (Turbopack)                                           |
| `npm run build`      | Production build                                                         |
| `npm run start`      | Production server (requires `SESSION_SECRET`)                            |
| `npm run lint`       | ESLint                                                                   |
| `npm run typecheck`  | `tsc --noEmit` (run `npx next typegen` first after adding routes)        |
| `npm run format`     | Prettier (with Tailwind class sorting)                                   |
| `npm test`           | Unit + integration tests (Vitest, includes Postgres RLS tests on PGlite) |
| `npm run test:e2e`   | Playwright; set `PLAYWRIGHT_BASE_URL` to reuse a running server          |
| `npm run demo:reset` | Regenerate demo data                                                     |

## What is real and what is simulated

| Area                                                  | Status                                                                                                                                                                                                             |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Matching, clarifications, simulator, workforce solver | Real, deterministic, rule-based. Unit tested.                                                                                                                                                                      |
| Resume suggestions                                    | Rule-based keyword/date extraction from pasted text, labelled as such. Not AI. Uploaded files are stored, not parsed.                                                                                              |
| Authentication                                        | Demo adapter: scrypt passwords + HMAC-signed httpOnly session cookie. Supabase Auth not wired yet.                                                                                                                 |
| Data                                                  | Local JSON file (`.data/`), single process. Supabase migrations + RLS exist and are tested on PGlite, but `APP_DATA_MODE=supabase` fails fast because the runtime adapter isn't built.                             |
| Billing                                               | Simulated plan changes and invoices (labelled "simulated") in demo mode. Real Stripe Checkout, Customer Portal and signed webhooks when `STRIPE_*` keys are set — not yet exercised against a live Stripe account. |
| Email                                                 | Not configured. Invitations, status links and reminders are shown as copyable links/in-app notifications; nothing is reported as emailed. Automatic reminders are not running.                                     |
| Calendar                                              | Interviews offer an `.ics` download. No calendar integration; the UI says so.                                                                                                                                      |
| Analytics                                             | Computed from the demo dataset. No claims about real time savings or hiring outcomes.                                                                                                                              |

## Documentation

- [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database schema](docs/DATABASE_SCHEMA.md)
- [Design system](docs/DESIGN_SYSTEM.md)
- [Implementation plan & checklist](docs/IMPLEMENTATION_PLAN.md)
- [Security](docs/SECURITY.md)

## Configuration

Copy `.env.example` to `.env.local`. Every integration is optional in development. In production `SESSION_SECRET` is required and the server refuses to serve requests without it.

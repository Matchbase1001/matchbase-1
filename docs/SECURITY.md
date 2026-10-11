# Security and privacy

This document describes the controls that exist in the code today, and what is still missing before production. It is not a certification; no external security review or penetration test has been done.

## Threat model (summary)

Assets: candidate personal information and documents, employer hiring decisions and notes, organisation billing state. Main threats: cross-tenant data access, privilege escalation inside an organisation (e.g. a hiring manager reaching unassigned jobs), candidate data exposure through the marketplace, entitlement bypass, and discriminatory screening.

## Authentication

- **Demo adapter (current):** passwords hashed with scrypt (per-user salt, constant-time compare). Sessions are an HMAC-SHA256-signed cookie (`mf_session`) — `httpOnly`, `SameSite=Lax`, `Secure` in production, 7-day expiry. Login is rate limited per email.
- `SESSION_SECRET` is required in production; the server refuses to serve requests without it. The development fallback secret is only used outside production.
- One-click demo persona sign-in is disabled outside demo mode.
- **Planned:** Supabase Auth replaces the demo session (see `docs/ARCHITECTURE.md`).

## Authorisation

Enforced on the server for every page, server action and route handler — never by hiding UI. `src/proxy.ts` only redirects signed-out visitors and is not relied on.

- `requireEmployer(permission?)` resolves the session, the active membership, the role's permissions and the organisation's **server-side** subscription. Plan features and limits are checked from that, never from client state. A cancelled subscription past its period end falls back to Free.
- Job-level access: `assertJobAccess` / `visibleJobs` — hiring managers only reach jobs assigned to them; other jobs return 404 rather than 403 so their existence isn't revealed.
- Sensitive pipeline stages (offer, hired — always, plus any the owner adds) need `applications:move_sensitive`.
- Simulator scenarios can be run by more roles than can apply them to a live job (`scenarios:apply`).
- Role → permission map: `src/server/auth/permissions.ts`. The SQL mirror `app.role_permissions` is checked for parity by a unit test.

### Database (Supabase migrations)

- RLS on every table; all privileges revoked from `anon`/`authenticated` and re-granted per table and per column.
- Subscriptions, invoices and Stripe events have no client write grants; only the service role (webhooks) writes them.
- Triggers enforce: open-job plan limit, sensitive-stage permission, at least one owner, and that child rows belong to the same organisation as their job.
- `tests/integration/supabase-rls.test.ts` runs the migrations on PGlite and checks tenant isolation, hiring-manager scoping, candidate privacy, marketplace gating, admin aggregates and protected columns as different roles.
- The service-role key is only read in `src/server/supabase/clients.ts` (`server-only`), never with a `NEXT_PUBLIC_` prefix.

## Candidate privacy

- **Applying is not consent to discovery.** Applicants without a profile are `applicant_only` and never appear in the marketplace. Profile holders are discoverable only after explicit opt-in, can pause at any time, and can hide specific organisations.
- **Marketplace previews are anonymised:** a stable alias, the candidate's headline, city and country, years of experience, skills, qualification names, up to two recent job titles, an availability summary and preferred hours. No name, email, phone, employer names or documents. Contact happens through an invitation the candidate can accept, decline or ask about.
- **Every full profile view is logged** (`data_access_logs`) and shown to the candidate on their privacy page, as are employer document downloads.
- Candidates can export their data (JSON), review consent history, and request deletion. A deletion request stops discovery immediately; **the deletion itself is not yet processed automatically** (see open items).
- Internal notes, overrides and match scores are never shown to candidates.
- **Platform administrators** see aggregates (counts, plans, usage) and audit action types only — no candidate records, documents or notes by default.
- Candidates are never charged for applying or creating a profile, and contact details are not sold.

## Fair screening

- `src/lib/fairness/guard.ts` blocks requirements and questions that target protected characteristics or obvious proxies (age, sex/gender, race/ethnicity, religion, sexual orientation, disability/health/pregnancy, marital/family status, nationality/national origin, appearance, political/union affiliation). Nationality filters are redirected to lawful work authorisation. This is a safety net, not legal review.
- Matching uses only the employer's stated requirements; attributes matching protected-characteristic keys are refused.
- Resume assistance never extracts dates of birth, nationality, photos or similar.
- No automated rejection: unknown information becomes a question, and every stage change is a human action. Overrides require a reason and are audited.
- Self-reported and clarification answers are labelled as such; nothing is marked verified.

## Input handling

- All server actions validate input with Zod (or explicit checks) regardless of client validation.
- Uploads: PDF or DOCX only, ≤ 5 MB, MIME type **and** magic bytes checked, stored outside the public directory under a generated key, and served only through access-checked route handlers with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- CSV import re-validates every mapped row on the server.
- Signed, purpose-bound tokens (HMAC) for applicant status links (90-day expiry) and team invitations (14-day expiry); a token for one purpose can't be replayed for another. The status page sets a `no-referrer` policy (so the token doesn't leak through outbound links) and is `noindex`.
- Rate limits on login, public applications, team invitations and marketplace invitations.
- Server Actions rely on Next.js's built-in origin check for CSRF protection. Route handlers are read-only apart from access logging (downloads, exports, `.ics`), except the Stripe webhook, which is authenticated by its signature.

## Headers

`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, restrictive `Permissions-Policy`, `X-Powered-By` removed. **No Content-Security-Policy yet** (see open items).

## Billing

- Stripe webhooks are verified with the signing secret before any processing; unverified requests are rejected. Events are de-duplicated (in memory today; `stripe_events` table in Supabase mode).
- Plan changes go through Stripe Checkout/Portal; the subscription changes only when the webhook arrives.
- Simulated billing exists only in demo mode and is labelled as simulated everywhere it appears.

## Auditing

`audit_logs` records security-relevant actions: team invitations and role changes, plan changes, job publishing and requirement changes, scenario applications, match overrides, stage changes, exports, settings changes and deletion requests. `data_access_logs` records who viewed which candidate and why.

## Secrets

No secrets in the repository. `.env.example` lists every variable with empty values. `.env*` files other than `.env.example` are git-ignored.

## Open items before production

- [ ] Supabase runtime adapter and Supabase Auth (the demo adapter is single-process and file-backed).
- [ ] Shared-store rate limiting and webhook idempotency (currently in memory).
- [ ] Content-Security-Policy with nonces.
- [ ] Deletion-request processing and data-retention schedules (e.g. purge applicant data N months after a job closes).
- [ ] Malware scanning for uploads.
- [ ] Email delivery with verified sender domains; account email verification and password reset.
- [ ] Multi-factor authentication for employer accounts.
- [ ] Error monitoring and security alerting.
- [ ] External security review / penetration test, and a legal review of the fairness guard and privacy notices per jurisdiction.

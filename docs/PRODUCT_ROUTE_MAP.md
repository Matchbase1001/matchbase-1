# Matchbase Hiring / Teams — route and entitlement map

Last updated: 2026-11-04 (bottom-sidebar Switch product; public `/hiring` `/teams` `/pricing`; authenticated `/app/*` entries).

## Products

| Product | Audience | Purpose |
| --- | --- | --- |
| **Matchbase Hiring** | Employer members with hiring permissions | Recruitment: jobs, candidates, applications, clarifications, interviews, offers, hiring messages |
| **Matchbase Teams** | Employees (My work) and managers (Manage team) | Workforce: onboarding, schedule, time, leave, payroll prep, team messages |
| **Personal Job Search** | Candidate accounts | Independent of employer products; private from employer Hiring |

One login, one organisation identity, shared membership/permissions/billing/audit. Not separate databases or auth systems.

## Public website (marketing)

| Path | Role |
| --- | --- |
| `/` | Platform overview — Hiring + Teams, connected journey, Sign in |
| `/hiring` | Matchbase Hiring product page; CTA → `/employers/signup?product=hiring` |
| `/teams` | Matchbase Teams product page; CTA → `/employers/signup?product=teams` |
| `/pricing` | Product access (Hiring / Teams / Both) + existing plan tiers |
| `/employers/*` | Employer marketing deep pages (features, solutions, login/signup) |
| `/login`, `/signup` | Shared auth (job seekers); employer auth under `/employers/login` |

**Do not collide:** public `/hiring` and `/teams` are marketing. Authenticated product homes are `/app/hiring` and `/app/teams`.

## Authenticated entry points

| Path | Behaviour |
| --- | --- |
| `/app/hiring` | Validates Hiring entitlement + member hiring permissions → `/employer/dashboard` |
| `/app/teams` | Employees → My work; managers → `/employer/teams`; both use responsibility preference |
| `/workplace` | Soft redirect → `/app/teams` |
| `/employer/workplace` | Soft redirect → `/employer/teams` |

Implementation routes remain under `/employer/*` and `/candidate/*`.

## Sidebar: Switch product

- **Top of sidebar:** product identity only (`Matchbase Hiring` / `Matchbase Teams`) — not a chooser.
- **Bottom of sidebar** (above Collapse): **Switch product** button → menu with both products, taglines, current checkmark.
- Shown **only** when the person has effective access to **both** products (org entitlement ∩ individual permissions).
- Switching preserves organisation, restores last valid destination per product (`mf-product-last-hiring` / `mf-product-last-teams`), falls back to product home.
- Mobile: same control in the mobile product header row.
- **Do not** use a top-left product dropdown.

## Organisation vs product vs location

| Control | Changes |
| --- | --- |
| Switch product | Hiring ↔ Teams |
| Org switcher (header) | Company context |
| Workplace filters | Location within the company |
| My work / Manage team | Responsibility **inside Teams** (not a product) |

## Primary navigation

### Hiring

Home · Jobs · Candidates · Interviews · Messages  
(+ contextual: offers, clarifications, shortlists, imports, analytics)

### Teams — Manage team

Home · Schedule · My Team · Time · Payroll · Messages · Requests  
(Notifications in header bell)

### Teams — My work

Home · Schedule · Pay · Messages · More  
(More: attendance, timesheets, requests, availability, documents, profile)

### Personal Job Search

Opened deliberately from the account menu when employed. Never promoted inside daily Teams work.

## Entitlements

- Org: `settings.enabledProducts.{hiring,teams}` — default **both on** until commercial SKUs are mapped (see decision below).
- Individual: hiring permission set vs teams-manage permission set (`src/lib/products/access.ts`).
- Buying both products does **not** grant payroll to recruiters or candidate-pool access to ordinary Teams managers.
- Product intent from public CTAs (`?product=hiring|teams|both`) is a **setup preference only**, not entitlement proof.

### Unresolved commercial decision

Map Stripe / plan catalogue to Hiring-only, Teams-only, and Hiring+Teams SKUs without silently removing existing paid access. Until then, `enabledProducts` defaults both on; admins may disable explicitly for demos.

## Preferences (non-authorising)

| Key | Storage | Meaning |
| --- | --- | --- |
| `mf-product` | localStorage + cookie | Last Hiring/Teams product for members with both |
| `mf-product-last-hiring` / `mf-product-last-teams` | localStorage | Last valid path in that product |
| `mf-teams-responsibility` | localStorage + cookie | My work vs Manage team |
| `mf-product-intent` | signup form field (+ optional cookie) | Public CTA preference into employer setup |

## Connected handover

Accepted offer → one Teams onboarding draft when Teams enabled (idempotent). Does not auto-activate employment, sign contracts, confirm shifts, approve time, or grant management access. Private interview notes stay in Hiring.

## Future domain flexibility

Logical homes `/app/hiring` and `/app/teams` can later map to product subdomains without splitting deployment; keep implementation under `/employer` and `/candidate` until then.

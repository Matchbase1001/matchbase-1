# Hiring / Teams product separation — verification notes

Date: 2026-11-04

## Implemented

| Area | Result |
| --- | --- |
| Public `/` | Platform overview with Hiring + Teams entry |
| Public `/hiring` | Hiring product page; CTA → `/employers/signup?product=hiring` |
| Public `/teams` | Teams product page; CTA → `/employers/signup?product=teams` |
| Public `/pricing` | Product access (Hiring / Teams / Both) + existing plan tiers |
| Auth homes | `/app/hiring` → `/employer/dashboard`; `/app/teams` → My work or Manage |
| Switch product | Bottom sidebar control; top shows product name only |
| Org preserved | Switch keeps Northwind; org switcher unchanged |
| Intent | Signup copy shows “We’ll open Matchbase Teams after setup” for `?product=teams` |

## Screenshots

- `public-home-products.png`
- `public-hiring-page.png`
- `public-teams-page.png`
- `switch-product-menu.png` (Teams shell + open Switch product menu)
- `hiring-app-shell.png` (after `/app/hiring`)
- `teams-my-work-jonah.png` (employee My work · Matchbase Teams)

## Automated

- `tsc --noEmit` clean
- `tests/unit/products-access.test.ts`, `products-routing.test.ts`, signup welcome path tests pass
- Full unit suite: product-related failures fixed; unrelated pre-existing failures may remain (e.g. workforce-invariants)

## Remaining / external

- Commercial Stripe SKU mapping for Hiring-only / Teams-only (**B** — documented, defaults both products on)
- Full Playwright coverage of all 25 scenarios
- Isolated production build + RLS/migration suites (not re-run in this pass to avoid disturbing the active demo server)
- Live payroll / statutory claims remain out of marketing scope until release confirms them

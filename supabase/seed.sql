-- Plan catalogue (mirrors DEFAULT_PLANS in src/lib/billing/plans.ts).
-- Prices and limits are initial commercial hypotheses, not validated pricing.
-- stripe_price_id is filled in per environment from STRIPE_PRICE_* values.

insert into public.subscription_plans (id, name, price_monthly, currency, limits, features, highlights) values
  ('free', 'Free', 0, 'USD',
    '{"activeJobs": 1, "applicationsPerMonth": 50, "seats": 2}',
    array['csv_import'],
    array['1 active job', '50 applications / month', 'Basic application forms', 'Basic candidate dashboard', 'Basic filtering']),
  ('growth', 'Growth', 99, 'USD',
    '{"activeJobs": 5, "applicationsPerMonth": 500, "seats": 5}',
    array['csv_import', 'matching_explanations', 'clarification_autopilot', 'saved_shortlists', 'basic_analytics'],
    array['Up to 5 active jobs', '500 applications / month', 'Advanced screening', 'Matching explanations', 'Clarification workflows', 'Saved shortlists', 'Basic analytics']),
  ('business', 'Business', 299, 'USD',
    '{"activeJobs": 20, "applicationsPerMonth": 3000, "seats": 25}',
    array['csv_import', 'matching_explanations', 'clarification_autopilot', 'saved_shortlists', 'basic_analytics', 'advanced_analytics', 'what_if_simulator', 'workforce_puzzle', 'team_collaboration', 'marketplace_discovery'],
    array['Up to 20 active jobs', '3,000 applications / month', 'Advanced automation', 'What-if Simulator', 'Workforce Puzzle', 'Team collaboration', 'Advanced analytics']),
  ('enterprise', 'Enterprise', null, 'USD',
    '{"activeJobs": null, "applicationsPerMonth": null, "seats": null}',
    array['csv_import', 'matching_explanations', 'clarification_autopilot', 'saved_shortlists', 'basic_analytics', 'advanced_analytics', 'what_if_simulator', 'workforce_puzzle', 'team_collaboration', 'marketplace_discovery', 'advanced_permissions'],
    array['Higher limits', 'Multiple departments', 'Advanced permissions', 'Custom integrations', 'Dedicated support', 'Enterprise reporting'])
on conflict (id) do update set
  name = excluded.name, price_monthly = excluded.price_monthly, currency = excluded.currency,
  limits = excluded.limits, features = excluded.features, highlights = excluded.highlights;

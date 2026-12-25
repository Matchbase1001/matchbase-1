-- The payroll onboarding task said "(status only in demo)" on the live site.
update public.onboarding_tasks
set label = 'Payroll setup: tax, bank and super (through Xero)'
where kind = 'payroll_setup' and label = 'Payroll setup (status only in demo)';

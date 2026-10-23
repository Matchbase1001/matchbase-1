/**
 * Xero Payroll: full-width pages with a Payroll ▾ menu (no left sub-sidebar).
 * Matches Xero’s header + white content panels.
 */
export default function PayrollLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-w-0">{children}</div>;
}

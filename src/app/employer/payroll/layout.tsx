import { isLiveData, LiveUnavailable } from "@/components/shell/live-unavailable";

/**
 * Xero Payroll: full-width pages with a Payroll ▾ menu (no left sub-sidebar).
 * Matches Xero’s header + white content panels.
 */
export default function PayrollLayout({ children }: { children: React.ReactNode }) {
  // Pay runs, payslips, STP and super use synthetic data and the demo store only.
  if (isLiveData()) return <LiveUnavailable feature="Payroll" />;
  return <div className="min-w-0">{children}</div>;
}

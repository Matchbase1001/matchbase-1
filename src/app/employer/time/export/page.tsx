import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { PayrollExportHub, type HubPerson } from "@/components/payroll/payroll-export-hub";
import { buildPeriodHours, hoursText, periodBounds } from "@/lib/payroll/export/hours";
import { periodFromSearch, periodLabel, shiftPeriod, PERIOD_LENGTHS } from "@/lib/payroll/export/period";
import type { ExportProvider } from "@/lib/payroll/export/formats";
import { requireEmployer } from "@/server/auth/session";
import { defaultHolidays } from "@/server/actions/payroll-export";
import { listExports, loadIntegrations } from "@/server/payroll-export/store";
import { xeroConfigured } from "@/server/payroll-export/xero";
import { loadTimeWindow } from "@/server/queries/time-window";

export const metadata: Metadata = { title: "Export to payroll" };

const XERO_MESSAGES: Record<string, string> = {
  connected: "Xero is connected.",
  cancelled: "Connecting Xero was cancelled.",
  expired: "That Xero sign-in link expired. Try connecting again.",
  failed: "Connecting Xero didn't work.",
  not_configured: "Xero isn't set up on this site yet. Add XERO_CLIENT_ID and XERO_CLIENT_SECRET in Vercel, then redeploy.",
};

export default async function PayrollExportPage({ searchParams }: { searchParams: Promise<{ from?: string; days?: string; provider?: string; xero?: string; reason?: string }> }) {
  const ctx = await requireEmployer("payroll:view");
  const sp = await searchParams;
  const tz = ctx.org.settings.timezone || "Australia/Melbourne";
  const period = periodFromSearch(sp, tz);
  const [integrations, exports, window] = await Promise.all([
    loadIntegrations(ctx.org.id),
    listExports(ctx.org.id),
    loadTimeWindow(ctx.org.id, periodBounds(period).fromIso, periodBounds(period).toIso),
  ]);
  const holidays = integrations.generic.settings.holidays ?? (await defaultHolidays());
  const hours = buildPeriodHours({ period, employees: window.employees.filter((e) => e.status === "active" || e.status === "ended" || e.status === "inactive"), timesheets: window.timesheets, holidays: new Set(holidays) });
  const people: HubPerson[] = hours.map((h) => ({
    employeeId: h.employeeId,
    fullName: h.fullName,
    email: h.email,
    hours: hoursText(h.totalMinutes),
    payrollIds: h.payrollIds ?? {},
  }));
  const notApproved = window.timesheets.filter((t) => t.status === "submitted").length;
  const provider = (["xero", "employment_hero", "myob", "generic"] as const).includes(sp.provider as ExportProvider) ? (sp.provider as ExportProvider) : undefined;
  const nav = (from: string, days = period.days) => `/employer/time/export?from=${from}&days=${days}${provider ? `&provider=${provider}` : ""}`;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Time & pay"
        title="Export to payroll"
        description="Send approved hours to Xero, or download a file for Employment Hero, MYOB or any other payroll system. Pay rates, tax, super, payslips and the bank file are then done in that system."
        actions={
          <Button asChild variant="secondary">
            <Link href={`/employer/time/review?from=${period.start}&days=${period.days}`}>Review timesheets</Link>
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={nav(shiftPeriod(period, -1))} aria-label="Previous period">
            <ChevronLeft />
          </Link>
        </Button>
        <span className="text-sm font-medium">{periodLabel(period)}</span>
        <Button asChild variant="ghost" size="sm">
          <Link href={nav(shiftPeriod(period, 1))} aria-label="Next period">
            <ChevronRight />
          </Link>
        </Button>
        <span className="ml-2 text-[13px] text-muted-foreground">Period length:</span>
        {PERIOD_LENGTHS.map((d) => (
          <Link
            key={d}
            href={nav(period.start, d)}
            className={`rounded-md px-2 py-1 text-[13px] ${d === period.days ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-surface-subtle"}`}
          >
            {d === 7 ? "Week" : d === 14 ? "Fortnight" : "4 weeks"}
          </Link>
        ))}
      </div>

      <PayrollExportHub
        period={{ start: period.start, end: period.end, days: period.days }}
        people={people}
        notApproved={notApproved}
        initialProvider={provider}
        canManage={ctx.can("payroll:manage_data")}
        canExport={ctx.can("payroll:calculate")}
        settings={{
          employment_hero: integrations.employment_hero.settings,
          myob: integrations.myob.settings,
          xero: integrations.xero.settings.xero ?? {},
        }}
        holidays={holidays}
        xero={{ configured: xeroConfigured(), connectedName: integrations.xero.connectedTenantName, connectedAt: integrations.xero.connectedAt }}
        xeroMessage={sp.xero ? `${XERO_MESSAGES[sp.xero] ?? ""}${sp.reason ? ` ${sp.reason}` : ""}` : undefined}
        history={exports.map((e) => ({
          id: e.id,
          provider: e.provider,
          period: `${e.periodStart} – ${e.periodEnd}`,
          periodStart: e.periodStart,
          status: e.status,
          people: e.employeeCount,
          hours: hoursText(e.totalMinutes),
          by: e.createdByName ?? "",
          at: e.createdAt,
        }))}
      />
    </div>
  );
}

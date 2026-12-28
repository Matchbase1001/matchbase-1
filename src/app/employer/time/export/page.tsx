import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { PayrollExportHub, type HubPerson } from "@/components/payroll/payroll-export-hub";
import { buildPeriodHours, hoursText, PAY_CATEGORY_LABEL, periodBounds } from "@/lib/payroll/export/hours";
import { payForHours, SUPER_GUARANTEE_PERCENT, type PersonPay } from "@/lib/workforce/labour-cost";
import { periodFromSearch, periodLabel, shiftPeriod, PERIOD_LENGTHS } from "@/lib/payroll/export/period";
import type { ExportProvider } from "@/lib/payroll/export/formats";
import { requireEmployer } from "@/server/auth/session";
import { awardRulesFor, defaultHolidays } from "@/server/actions/payroll-export";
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
  // Split hours by each workplace's award (e.g. retail MA000004: weekday after 6pm, Saturday, Sunday), then price them.
  const rulesFor = await awardRulesFor(ctx.org);
  const payEmployees = window.employees.filter((e) => e.status === "active" || e.status === "ended" || e.status === "inactive");
  const hours = buildPeriodHours({ period, employees: payEmployees, timesheets: window.timesheets, holidays: new Set(holidays), rulesFor });
  const sheetById = new Map(window.timesheets.map((t) => [t.id, t]));
  const pay = ctx.can("payroll:view") ? payForHours({ hours, employees: payEmployees, rulesForTimesheet: (id) => rulesFor(sheetById.get(id) ?? {}), periodDays: period.days }) : [];
  const noIndustry = (ctx.org.workplaces ?? []).filter((w) => !w.industry).map((w) => w.label);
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

      {pay.length ? <PayBreakdown pay={pay} noIndustry={noIndustry} /> : null}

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

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Pay worked out from each person's base rate and the award loadings, for the approved hours in this period. */
function PayBreakdown({ pay, noIndustry }: { pay: PersonPay[]; noIndustry: string[] }) {
  const priced = pay.filter((p) => p.baseRateCents || p.annualSalaryCents);
  const missing = pay.filter((p) => !p.baseRateCents && !p.annualSalaryCents);
  const gross = priced.reduce((t, p) => t + p.grossCents, 0);
  const superTotal = priced.reduce((t, p) => t + p.superCents, 0);
  return (
    <section className="rounded-3xl border border-card-border bg-surface p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-navy">Pay for this period</h2>
          <p className="text-sm text-muted-foreground">
            Worked out from each person&apos;s base rate and the award loadings for weekday evenings, Saturdays, Sundays, public holidays and overtime. Casual loading is added for casuals.
            Before tax. Your payroll system makes the final payslip.
          </p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold tabular-nums text-navy">{money(gross)}</p>
          <p className="text-xs text-muted-foreground">
            + {money(superTotal)} super ({SUPER_GUARANTEE_PERCENT}%)
          </p>
        </div>
      </div>
      {noIndustry.length ? (
        <p className="mt-3 rounded-xl bg-warning-bg px-3 py-2 text-sm text-warning-fg">
          {noIndustry.join(", ")} {noIndustry.length === 1 ? "has" : "have"} no industry set, so only weekend, public holiday and overtime rates apply there.{" "}
          <Link href="/employer/details" className="font-semibold underline">
            Choose Retail (MA000004) for each workplace
          </Link>{" "}
          to add the after-6pm rate.
        </p>
      ) : null}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Person</th>
              <th className="py-2 pr-3 font-medium">Base rate</th>
              <th className="py-2 pr-3 font-medium">Hours and loadings</th>
              <th className="py-2 pr-3 text-right font-medium">Pay</th>
              <th className="py-2 text-right font-medium">Super</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {priced.map((p) => (
              <tr key={p.employeeId} className="align-top">
                <td className="py-3 pr-3">
                  <span className="block font-medium">{p.fullName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {p.annualSalaryCents ? "Salaried" : p.casual ? "Casual" : "Permanent"} · {hoursText(p.totalMinutes)}
                  </span>
                </td>
                <td className="py-3 pr-3 tabular-nums">{p.annualSalaryCents ? `${money(p.annualSalaryCents)} a year` : `${money(p.baseRateCents!)}/h`}</td>
                <td className="py-3 pr-3">
                  {p.annualSalaryCents ? <p className="text-muted-foreground">Salary for the period ({money(Math.round(p.annualSalaryCents / 52))} a week)</p> : null}
                  <ul className="space-y-0.5 tabular-nums">
                    {p.lines.map((l) => (
                      <li key={`${l.category}-${l.percent}`}>
                        <span className="text-muted-foreground">{PAY_CATEGORY_LABEL[l.category]}:</span> {hoursText(l.minutes)} × {money(l.rateCents)} ({l.percent}%) ={" "}
                        <span className="font-medium">{money(l.amountCents)}</span>
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="py-3 pr-3 text-right font-semibold tabular-nums">{money(p.grossCents)}</td>
                <td className="py-3 text-right tabular-nums text-muted-foreground">{money(p.superCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {missing.length ? (
        <p className="mt-3 text-sm text-warning-fg">
          No base rate or salary yet for {missing.map((p) => p.fullName).join(", ")}, so their pay isn&apos;t worked out. Add it on each person&apos;s profile in Employees (Pay).
        </p>
      ) : null}
    </section>
  );
}

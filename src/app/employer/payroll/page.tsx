import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  ClipboardList,
  FileSpreadsheet,
  History,
  Leaf,
  Settings2,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import { requireEmployer } from "@/server/auth/session";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { perfLog, perfStart } from "@/server/perf-log";
import { aud, employeePayrollTab, payRunStatusLabel, safeDateLabel, timesheetFilter, timesheetHours } from "@/lib/payroll/display";
import { addPayRunHref, inPayPeriod, suggestedPayPeriod } from "@/lib/payroll/pay-period";
import { zonedParts } from "@/lib/workforce/intervals";
import { SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";
import { getActivePayrollProvider, payrollConnectionSummary } from "@/lib/payroll/provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PayrollFlowBanner } from "@/components/payroll/payroll-flow-banner";
import { PayrollMenuDropdown } from "@/components/payroll/payroll-chrome";
import { MetricTile, MetricTileGrid, SurfaceSection, WorkspaceLink } from "@/components/shell/app-page";

export const metadata: Metadata = { title: "Payroll overview" };

const DESTINATIONS = [
  { href: "/employer/payroll/employees", label: "Employees", detail: "Profiles, rates, and readiness", icon: Users },
  { href: "/employer/payroll/timesheets", label: "Timesheets", detail: "Approve hours before pay", icon: ClipboardList },
  { href: "/employer/payroll/leave", label: "Leave", detail: "Requests that affect cover", icon: Leaf },
  { href: "/employer/payroll/pay-runs", label: "Pay runs", detail: "Prepare and finalise", icon: Wallet },
  { href: "/employer/payroll/super", label: "Super", detail: "Sandbox super batches", icon: ShieldCheck },
  { href: "/employer/payroll/stp", label: "STP", detail: "Reporting status", icon: FileSpreadsheet },
  { href: "/employer/payroll/history", label: "History", detail: "Past pay activity", icon: History },
  { href: "/employer/payroll/settings", label: "Settings", detail: "Schedules and pay items", icon: Settings2 },
] as const;

export default async function PayrollOverviewPage() {
  const started = perfStart();
  try {
  const ctx = await requireEmployer("payroll:view");
  const [workforce, payroll] = await Promise.all([loadOrgWorkforce(ctx.org.id), payrollWorkspace(ctx.org, ctx.user)]);
  const employees = workforce.employees.filter((e) => e.status !== "onboarding" && e.status !== "pending");
  const current = employees.filter((e) => employeePayrollTab(e) === "current").length;
  const onboarding = employees.filter((e) => employeePayrollTab(e) === "onboarding").length;
  const timesheets = workforce.timesheets;
  const pendingTs = timesheets.filter((t) => timesheetFilter(t) === "pending").length;
  const schedules = (payroll.paySchedules ?? []).filter((s) => s.orgId === ctx.org.id);
  const tz = ctx.org.settings.timezone || "Australia/Sydney";
  const today = zonedParts(new Date().toISOString(), tz).date;
  const runs = (payroll.payRuns ?? []).filter((p) => p.orgId === ctx.org.id);
  const period = suggestedPayPeriod(schedules[0], runs, timesheets, tz, today);
  const periodSheets = period ? timesheets.filter((t) => inPayPeriod(t, period, tz)) : [];
  const pendingInPeriod = periodSheets.filter((t) => timesheetFilter(t) === "pending").length;
  const readySheets = periodSheets.filter((t) => t.status === "approved" && !t.consumedByPayRunId && !t.reservedByPayRunId);
  const readyHours = readySheets.reduce((sum, t) => sum + timesheetHours(t), 0);
  const draftRuns = runs
    .filter((r) => r.status === "draft" || r.status === "calculated" || r.status === "needs_recalculation")
    .sort((a, b) => b.payDate.localeCompare(a.payDate));
  const needsRecalc = draftRuns.filter((r) => r.status === "needs_recalculation").length;
  const finalised = runs.filter((r) => r.status === "finalised").length;
  const connection = payrollConnectionSummary(getActivePayrollProvider());

  return (
    <div>
      <div className="mb-2">
        <PayrollMenuDropdown />
      </div>

      <header className="relative mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-sm font-medium tracking-wide text-primary">Payroll</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy">Payroll overview</h1>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Approve this period’s timesheets, add a pay run, review each payslip, then finalise. Finalising issues payslips. Payment, STP, and super stay separate.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary">
            <Link href="/employer/payroll/timesheets">Review timesheets</Link>
          </Button>
          <Button asChild>
            <Link href="/employer/payroll/pay-runs">
              Open pay runs
              <ArrowRight />
            </Link>
          </Button>
        </div>
      </header>

      <PayrollFlowBanner
        pendingInPeriod={period ? pendingInPeriod : pendingTs}
        pendingOutside={period ? Math.max(0, pendingTs - pendingInPeriod) : 0}
        readyCount={readySheets.length}
        readyHours={readyHours}
        periodLabel={period ? `${safeDateLabel(period.start)} – ${safeDateLabel(period.end)}` : undefined}
        payDateLabel={period ? safeDateLabel(period.payDate) : undefined}
        reviewHref="/employer/payroll/timesheets?status=pending"
        usingWeeklyFallback={Boolean(period && !schedules[0])}
        addHref={period ? addPayRunHref(period, schedules[0]?.id) : undefined}
      />

      <MetricTileGrid>
        <MetricTile href="/employer/payroll/employees?tab=current" label="On payroll" value={current} sub="Current employees" />
        <MetricTile href="/employer/payroll/employees?tab=onboarding" label="Onboarding" value={onboarding} sub="Setup still open" />
        <MetricTile href="/employer/payroll/timesheets?status=pending" label="Pending hours" value={pendingTs} sub="Awaiting approval" alert={pendingTs > 0} />
        <MetricTile
          href="/employer/payroll/pay-runs?view=draft"
          label="Open runs"
          value={draftRuns.length}
          sub={needsRecalc ? `${needsRecalc} need recalc` : `${finalised} finalised (not paid)`}
          alert={needsRecalc > 0}
        />
      </MetricTileGrid>

      <div className="relative mb-8 grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <SurfaceSection
          title="Open pay runs"
          description="Drafts reserve approved hours until you finalise or cancel. Finalise ≠ paid."
          action={
            <Link href="/employer/payroll/pay-runs" className="text-sm font-medium text-primary hover:underline">
              View all
            </Link>
          }
        >
          {draftRuns.length ? (
            <ul className="divide-y divide-border">
              {draftRuns.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/employer/payroll/pay-runs/${r.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5 transition-colors hover:bg-surface-subtle/80 sm:px-2"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                        <CalendarClock className="size-4 text-muted-foreground" aria-hidden />
                        <span className="tabular-nums">
                          {r.periodStartsAt.slice(0, 10)} – {r.periodEndsAt.slice(0, 10)}
                        </span>
                        <Badge tone={r.status === "needs_recalculation" ? "warning" : "outline"}>{payRunStatusLabel(r.status)}</Badge>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">Pay date {r.payDate} · synthetic rule pack</p>
                    </div>
                    <p className="text-base font-semibold tabular-nums text-navy">{aud(r.totals.netCents)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center">
              <p className="font-medium text-foreground">No open pay runs</p>
              <p className="mt-1 text-sm text-muted-foreground">Approve timesheets, then add a pay run for the period.</p>
              <Button asChild className="mt-4" size="sm">
                <Link href="/employer/payroll/pay-runs">Open pay runs</Link>
              </Button>
            </div>
          )}
        </SurfaceSection>

        <SurfaceSection title="Workspace" description="Jump into the surface you need.">
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            {DESTINATIONS.map((d) => (
              <li key={d.href}>
                <WorkspaceLink href={d.href} label={d.label} detail={d.detail} icon={d.icon} />
              </li>
            ))}
          </ul>
        </SurfaceSection>
      </div>

      <p className="relative text-xs leading-relaxed text-muted-foreground">
        <span className="font-medium text-foreground/80">{connection.headline}</span>
        {" · "}
        {connection.detail} STP: {connection.supportsStp ? "supported" : "blocked"}. Bank payment:{" "}
        {connection.supportsLiveAbaPayment ? "supported" : "blocked"}. Rule pack: {SYNTHETIC_RULE_PACK.label}.
      </p>
    </div>
  );
  } finally {
    perfLog("page.employer.payroll", started);
  }
}

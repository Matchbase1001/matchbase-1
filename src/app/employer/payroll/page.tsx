import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Banknote,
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
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { aud, employeePayrollTab, payRunStatusLabel, timesheetFilter } from "@/lib/payroll/display";
import { SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";
import { getActivePayrollProvider, payrollConnectionSummary } from "@/lib/payroll/provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PayrollMenuDropdown } from "@/components/payroll/payroll-chrome";
import { MetricTile, MetricTileGrid, PulseStep, SidebarHero, SurfaceSection, WorkspaceLink } from "@/components/shell/app-page";

export const metadata: Metadata = { title: "Payroll overview" };

const DESTINATIONS = [
  { href: "/employer/payroll/employees", label: "Employees", detail: "Profiles, rates, and readiness", icon: Users },
  { href: "/employer/payroll/timesheets", label: "Timesheets", detail: "Approve hours before pay", icon: ClipboardList },
  { href: "/employer/payroll/leave", label: "Leave", detail: "Requests that affect cover", icon: Leaf },
  { href: "/employer/payroll/pay-runs", label: "Pay runs", detail: "Prepare and finalise", icon: Wallet },
  { href: "/employer/payroll/super", label: "Super", detail: "Demo super batches", icon: ShieldCheck },
  { href: "/employer/payroll/stp", label: "STP", detail: "Reporting status", icon: FileSpreadsheet },
  { href: "/employer/payroll/history", label: "History", detail: "Past pay activity", icon: History },
  { href: "/employer/payroll/settings", label: "Settings", detail: "Schedules and pay items", icon: Settings2 },
] as const;

export default async function PayrollOverviewPage() {
  const ctx = await requireEmployer("payroll:view");
  const state = wf(db());
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const current = employees.filter((e) => employeePayrollTab(e) === "current").length;
  const onboarding = employees.filter((e) => employeePayrollTab(e) === "onboarding").length;
  const timesheets = (state.timesheets ?? []).filter((t) => t.orgId === ctx.org.id);
  const pendingTs = timesheets.filter((t) => timesheetFilter(t) === "pending").length;
  const approvedUnconsumed = timesheets.filter((t) => t.status === "approved" && !t.consumedByPayRunId).length;
  const runs = (state.payRuns ?? []).filter((p) => p.orgId === ctx.org.id);
  const draftRuns = runs
    .filter((r) => r.status === "draft" || r.status === "calculated" || r.status === "needs_recalculation")
    .sort((a, b) => b.payDate.localeCompare(a.payDate));
  const draftNet = draftRuns.reduce((s, r) => s + r.totals.netCents, 0);
  const connection = payrollConnectionSummary(getActivePayrollProvider());

  const pulse = [
    { label: "Hours", hint: pendingTs ? `${pendingTs} pending` : "Clear", done: pendingTs === 0 },
    { label: "Prepare", hint: draftRuns.length ? `${draftRuns.length} open` : "Ready", done: draftRuns.length > 0 || approvedUnconsumed === 0 },
    { label: "Finalise", hint: "Payslips", done: false },
    { label: "Paid", hint: "Provider only", done: false },
  ];

  return (
    <div>
      <div className="mb-2">
        <PayrollMenuDropdown />
      </div>

      <header className="relative mb-8 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-sm font-medium tracking-wide text-primary">Payroll</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-navy sm:text-4xl">Move money with confidence</h1>
          <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
            Approved hours become pay runs. Finalising issues payslips — payment only after a provider confirms it.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary">
            <Link href="/employer/payroll/timesheets">Review timesheets</Link>
          </Button>
          <Button asChild>
            <Link href="/employer/payroll/pay-runs">
              Pay employees
              <ArrowRight />
            </Link>
          </Button>
        </div>
      </header>

      <SidebarHero>
        <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Banknote className="size-5 text-sidebar-muted" aria-hidden />
              <span className="text-sm font-medium text-sidebar-muted">Open pay liability</span>
              <Badge tone="outline" className="border-white/20 bg-white/10 text-sidebar-foreground">
                Demo · not paid
              </Badge>
            </div>
            <p className="mt-3 text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">
              {draftRuns.length ? aud(draftNet) : aud(0)}
            </p>
            <p className="mt-2 text-sm text-sidebar-muted">
              {draftRuns.length
                ? `${draftRuns.length} open run${draftRuns.length === 1 ? "" : "s"} · ${approvedUnconsumed} approved timesheet${approvedUnconsumed === 1 ? "" : "s"} waiting`
                : pendingTs
                  ? `${pendingTs} timesheet${pendingTs === 1 ? "" : "s"} still need approval before you can prepare a run`
                  : "Nothing queued — approve hours or prepare a new run when ready"}
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              <Button asChild className="bg-white text-[#14213d] hover:bg-white/90">
                <Link href="/employer/payroll/pay-runs">
                  {draftRuns.length ? "Continue pay run" : "Start a pay run"}
                  <ArrowRight />
                </Link>
              </Button>
              <Button asChild variant="ghost" className="text-sidebar-foreground hover:bg-white/10 hover:text-sidebar-foreground">
                <Link href="/employer/payroll/settings">Provider & settings</Link>
              </Button>
            </div>
          </div>

          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
            {pulse.map((step, i) => (
              <PulseStep key={step.label} index={i + 1} label={step.label} hint={step.hint} done={step.done} />
            ))}
          </ol>
        </div>
      </SidebarHero>

      <MetricTileGrid>
        <MetricTile href="/employer/payroll/employees?tab=current" label="On payroll" value={current} sub="Current employees" />
        <MetricTile href="/employer/payroll/employees?tab=onboarding" label="Onboarding" value={onboarding} sub="Setup still open" />
        <MetricTile href="/employer/payroll/timesheets?status=pending" label="Pending hours" value={pendingTs} sub="Awaiting approval" alert={pendingTs > 0} />
        <MetricTile
          href="/employer/payroll/pay-runs?view=draft"
          label="Open runs"
          value={draftRuns.length}
          sub="Prepared drafts"
          alert={draftRuns.some((r) => r.status === "needs_recalculation")}
        />
      </MetricTileGrid>

      <div className="relative mb-8 grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <SurfaceSection
          title="Open pay runs"
          description="Drafts reserve approved hours until you finalise or cancel."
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
                    href="/employer/payroll/pay-runs"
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
              <p className="mt-1 text-sm text-muted-foreground">When timesheets are approved, prepare a run from Pay employees.</p>
              <Button asChild className="mt-4" size="sm">
                <Link href="/employer/payroll/pay-runs">Pay employees</Link>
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
        {connection.detail} Rule pack: {SYNTHETIC_RULE_PACK.label}.
      </p>
    </div>
  );
}

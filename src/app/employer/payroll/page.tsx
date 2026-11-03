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
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { wf } from "@/server/services/workforce";
import { aud, employeePayrollTab, PAYROLL_WORKFLOW_STEPS, payRunStatusLabel, timesheetFilter } from "@/lib/payroll/display";
import { SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";
import { getActivePayrollProvider, payrollConnectionSummary } from "@/lib/payroll/provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PayrollMenuDropdown } from "@/components/payroll/payroll-chrome";
import { ExceptionStrip, MetricTile, MetricTileGrid, SurfaceSection, WorkspaceLink } from "@/components/shell/app-page";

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
  const workforce = await loadOrgWorkforce(ctx.org.id);
  const employees = workforce.employees;
  const current = employees.filter((e) => employeePayrollTab(e) === "current").length;
  const onboarding = employees.filter((e) => employeePayrollTab(e) === "onboarding").length;
  const timesheets = workforce.timesheets;
  const pendingTs = timesheets.filter((t) => timesheetFilter(t) === "pending").length;
  const approvedUnconsumed = timesheets.filter((t) => t.status === "approved" && !t.consumedByPayRunId).length;
  const runs =
    dataMode() === "demo" ? (wf(db()).payRuns ?? []).filter((p) => p.orgId === ctx.org.id) : [];
  const draftRuns = runs
    .filter((r) => r.status === "draft" || r.status === "calculated" || r.status === "needs_recalculation")
    .sort((a, b) => b.payDate.localeCompare(a.payDate));
  const needsRecalc = draftRuns.filter((r) => r.status === "needs_recalculation").length;
  const draftNet = draftRuns.reduce((s, r) => s + r.totals.netCents, 0);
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
            {PAYROLL_WORKFLOW_STEPS.join(" → ")}. Finalise issues payslips; payment, STP, and super stay separate.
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

      <ol className="mb-5 flex flex-wrap gap-1.5 text-[12px]" aria-label="Payroll workflow">
        {PAYROLL_WORKFLOW_STEPS.map((step, i) => (
          <li
            key={step}
            className="inline-flex items-center rounded-md border border-border bg-surface-subtle px-2 py-1 text-muted-foreground"
          >
            <span className="mr-1.5 tabular-nums text-foreground/70">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>

      {pendingTs > 0 || needsRecalc > 0 || draftRuns.length > 0 ? (
        <ExceptionStrip
          href={needsRecalc || draftRuns.length ? "/employer/payroll/pay-runs?view=draft" : "/employer/payroll/timesheets?status=pending"}
          linkLabel={needsRecalc ? "Recalculate" : draftRuns.length ? "Continue pay run" : "Review hours"}
        >
          <span className="font-medium">
            {needsRecalc
              ? `${needsRecalc} run${needsRecalc === 1 ? "" : "s"} need recalculation`
              : pendingTs
                ? `${pendingTs} pending timesheet${pendingTs === 1 ? "" : "s"}`
                : `${aud(draftNet)} open`}
          </span>
          <span className="text-muted-foreground">
            {" "}
            ·{" "}
            {needsRecalc
              ? "Inputs changed — numbers are stale until recalculated"
              : pendingTs
                ? "Approve hours before calculate"
                : `${draftRuns.length} draft · ${approvedUnconsumed} approved timesheet${approvedUnconsumed === 1 ? "" : "s"} ready`}
          </span>
          <Badge tone="outline" className="ml-2 align-middle">
            Demo · not paid
          </Badge>
        </ExceptionStrip>
      ) : null}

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
              <p className="mt-1 text-sm text-muted-foreground">Choose a period on Pay runs after timesheets are approved.</p>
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
}

import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SurfaceSection } from "@/components/shell/app-page";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { employerTodayTasks } from "@/server/services/today";
import { assembleRequestTracker } from "@/lib/workforce/request-tracker";

export const metadata: Metadata = { title: "Teams · Home" };

/**
 * Matchbase Teams management home — next actions for schedule, requests, time and payroll.
 * Does not surface Hiring pipeline or candidate-pool work.
 */
export default async function TeamsHomePage() {
  const ctx = await requireEmployer();
  if (
    !ctx.can("roster:view") &&
    !ctx.can("employees:view") &&
    !ctx.can("timesheets:approve") &&
    !ctx.can("payroll:view") &&
    !ctx.can("onboarding:review")
  ) {
    return (
      <>
        <PageHeader title="Matchbase Teams" description="Your access does not include team management tools." />
        <p className="text-sm text-muted-foreground">
          If you are an employee, open{" "}
          <Link href="/candidate/employee?view=overview" className="font-medium text-primary hover:underline">
            My work
          </Link>
          .
        </p>
      </>
    );
  }

  const mode = dataMode();
  const workforce = await loadOrgWorkforce(ctx.org.id);
  // Derived workplace tasks only (gaps, cover, time, starters, payroll). Demo read model for now.
  const todayTasks = mode === "demo" ? employerTodayTasks(db(), ctx.org.id).filter((t) => t.kind !== "request_to_decide") : [];

  const openRequests =
    workforce != null
      ? assembleRequestTracker({
          orgId: ctx.org.id,
          employees: workforce.employees,
          swaps: workforce.shiftSwapRequests,
          extraHours: workforce.extraHoursRequests,
          corrections: workforce.attendanceCorrections,
          onboardingTasks: mode === "demo" ? (db().onboardingTasks ?? []) : [],
          timesheets: workforce.timesheets,
          shifts: workforce.shiftDemands,
          maps: {
            employeeName: (id) => workforce.employees.find((e) => e.id === id)?.fullName,
          },
          kinds: ["leave", "absence", "swap", "extra_hours", "attendance_correction", "onboarding_review", "payroll_enquiry"],
          openOnly: true,
        })
      : [];

  const starters = workforce?.employees.filter((e) => e.status === "onboarding" || e.status === "pending") ?? [];
  const pendingTime = workforce?.timesheets.filter((t) => t.status === "submitted") ?? [];

  return (
    <>
      <PageHeader
        eyebrow="Matchbase Teams"
        title="Today"
        description="Shifts, requests, new starters and time that need a decision — Hiring stays in Matchbase Hiring."
      />

      <SurfaceSection className="mb-6" title="What needs you" description="One row, one next action. Scheduling, attendance and payroll stay on their own records.">
        {todayTasks.length === 0 && openRequests.length === 0 && starters.length === 0 && pendingTime.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing needs attention right now. Gaps, requests and time exceptions will appear here as they happen.</p>
        ) : (
          <ul className="divide-y divide-border">
            {todayTasks.slice(0, 6).map((task) => (
              <li key={task.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Badge tone={task.severity === "high" ? "danger" : "neutral"}>{task.kind.replaceAll("_", " ")}</Badge>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{task.title}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{task.detail}</span>
                </span>
                <Button asChild size="sm" variant="secondary">
                  <Link href={task.href}>{task.actionLabel}</Link>
                </Button>
              </li>
            ))}
            {openRequests.slice(0, 4).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Badge tone="warning">{r.kindLabel}</Badge>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.subjectLabel}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{r.nextAction}</span>
                </span>
                <Button asChild size="sm" variant="secondary">
                  <Link href="/employer/requests?tab=workplace">Open requests</Link>
                </Button>
              </li>
            ))}
            {starters.slice(0, 3).map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Badge>starter</Badge>
                <span className="min-w-0 flex-1 text-sm font-medium">{e.fullName}</span>
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/employer/employees/${e.id}`}>Open</Link>
                </Button>
              </li>
            ))}
            {pendingTime.length ? (
              <li className="flex flex-wrap items-center gap-3 py-2.5">
                <Badge tone="warning">time</Badge>
                <span className="min-w-0 flex-1 text-sm font-medium">{pendingTime.length} timesheet{pendingTime.length === 1 ? "" : "s"} waiting</span>
                <Button asChild size="sm" variant="secondary">
                  <Link href="/employer/time">Review time</Link>
                </Button>
              </li>
            ) : null}
          </ul>
        )}
      </SurfaceSection>

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary" size="sm">
          <Link href="/employer/roster">Schedule</Link>
        </Button>
        <Button asChild variant="secondary" size="sm">
          <Link href="/employer/employees">My Team</Link>
        </Button>
        <Button asChild variant="secondary" size="sm">
          <Link href="/employer/time">Time</Link>
        </Button>
        <Button asChild variant="secondary" size="sm">
          <Link href="/employer/payroll">Payroll</Link>
        </Button>
      </div>
    </>
  );
}

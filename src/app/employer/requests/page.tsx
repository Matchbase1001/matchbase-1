import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { wf } from "@/server/services/workforce";
import { RequestActions, ExtraHoursEmployerActions, LeaveEmployerActions } from "@/components/workforce/actions";
import { RequestTrackerList } from "@/components/workforce/request-tracker-list";
import { assembleRequestTracker, type TrackedRequestKind } from "@/lib/workforce/request-tracker";
import { employerScheduleHref } from "@/lib/workforce/workplace-hrefs";

export const metadata: Metadata = { title: "Requests" };

const WORKPLACE_KINDS: TrackedRequestKind[] = [
  "leave",
  "absence",
  "swap",
  "extra_hours",
  "attendance_correction",
  "onboarding_review",
  "payroll_enquiry",
];

export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; highlight?: string; kind?: string }>;
}) {
  const ctx = await requireEmployer();
  const sp = await searchParams;
  const canHiring = ctx.can("requests:submit") || ctx.can("requests:approve");
  const canWorkplace =
    ctx.can("roster:view") ||
    ctx.can("roster:edit") ||
    ctx.can("onboarding:review") ||
    ctx.can("payroll:view") ||
    ctx.can("timesheets:approve");
  if (!canHiring && !canWorkplace) {
    return <EmptyState title="No access" description="Your access does not include workplace or hiring requests." />;
  }

  const tab = sp.tab === "hiring" && canHiring ? "hiring" : canWorkplace ? "workplace" : "hiring";
  const mode = dataMode();
  const workforce = canWorkplace ? await loadOrgWorkforce(ctx.org.id) : null;
  // Hiring recruitment + user name maps still demo-bound (Bucket D).
  const demoState = mode === "demo" ? wf(db()) : null;
  const userName = (id: string) => demoState?.users.find((u) => u.id === id)?.name;
  const maps = {
    userName,
    employeeName: (id: string) =>
      workforce?.employees.find((e) => e.id === id)?.fullName ?? demoState?.employees?.find((e) => e.id === id)?.fullName,
  };

  const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
  const { filterEmployeesForWorkspace } = await import("@/lib/workforce/manage-workspace");
  const manage = canWorkplace ? await loadManageWorkspace(ctx.org) : null;
  const scopedEmployees = workforce ? filterEmployeesForWorkspace(workforce.employees, manage?.workplace?.id) : [];
  const scopedIds = new Set(scopedEmployees.map((employee) => employee.id));
  const activeEmployees = scopedEmployees.filter((employee) => employee.status === "active");
  const activeIds = new Set(activeEmployees.map((employee) => employee.id));
  const workplaceRows = canWorkplace && workforce
    ? assembleRequestTracker({
        orgId: ctx.org.id,
        employees: activeEmployees,
        swaps: workforce.shiftSwapRequests.filter((request) => activeIds.has(request.fromEmployeeId) || Boolean(request.toEmployeeId && activeIds.has(request.toEmployeeId))),
        extraHours: workforce.extraHoursRequests.filter((request) => activeIds.has(request.employeeId)),
        corrections: workforce.attendanceCorrections.filter((request) => activeIds.has(request.employeeId)),
        onboardingTasks: (demoState?.onboardingTasks ?? []).filter((task) => scopedIds.has(task.employeeId)),
        timesheets: workforce.timesheets.filter((sheet) => activeIds.has(sheet.employeeId)),
        shifts: workforce.shiftDemands.filter((shift) => !manage?.workplace || shift.workplaceId === manage.workplace.id),
        maps,
        kinds: WORKPLACE_KINDS,
        openOnly: true,
      }).filter((r) => !sp.kind || r.kind === sp.kind)
    : [];

  const hiringRows = canHiring
    ? assembleRequestTracker({
        orgId: ctx.org.id,
        recruitment: demoState?.recruitmentRequests ?? [],
        maps,
        kinds: ["recruitment"],
        openOnly: false,
      })
    : [];

  const actionsById: Record<string, ReactNode> = {};
  if (ctx.can("roster:edit")) {
    for (const row of workplaceRows) {
      if (row.kind === "leave" || row.kind === "absence") {
        if (row.status === "pending") actionsById[row.id] = <LeaveEmployerActions leaveId={row.id} />;
      }
      if (row.kind === "extra_hours" && row.status === "pending") {
        actionsById[row.id] = <ExtraHoursEmployerActions requestId={row.id} />;
      }
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Coordination"
        title="Request tracker"
        description="One list over leave, swaps, extra hours, corrections, onboarding reviews, and payroll enquiries — each still decides on its own record. Hiring cover requests stay separate."
      />

      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        {canWorkplace ? (
          <Link
            href="/employer/requests?tab=workplace"
            className={`rounded-md px-3 py-1.5 ${tab === "workplace" ? "bg-primary text-primary-foreground" : "bg-surface-subtle text-foreground hover:bg-muted"}`}
          >
            Workplace ({workplaceRows.length})
          </Link>
        ) : null}
        {canHiring ? (
          <Link
            href="/employer/requests?tab=hiring"
            className={`rounded-md px-3 py-1.5 ${tab === "hiring" ? "bg-primary text-primary-foreground" : "bg-surface-subtle text-foreground hover:bg-muted"}`}
          >
            Hiring ({hiringRows.filter((r) => r.status === "submitted" || r.status === "draft").length})
          </Link>
        ) : null}
        <Link href={employerScheduleHref()} className="rounded-md px-3 py-1.5 text-primary hover:underline">
          Open Schedule
        </Link>
      </div>

      {tab === "workplace" ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Source of truth stays on each domain record. Approving leave uses roster permission; corrections use timesheet review; onboarding uses onboarding review — there is no generic approve here.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {WORKPLACE_KINDS.map((k) => {
              const n = workplaceRows.filter((r) => r.kind === k).length;
              if (!n && sp.kind !== k) return null;
              return (
                <Link
                  key={k}
                  href={`/employer/requests?tab=workplace&kind=${k}`}
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[11px] hover:bg-surface-subtle"
                >
                  {k.replaceAll("_", " ")}
                  <Badge tone="neutral">{n}</Badge>
                </Link>
              );
            })}
            {sp.kind ? (
              <Link href="/employer/requests?tab=workplace" className="text-[11px] text-primary hover:underline">
                Clear filter
              </Link>
            ) : null}
          </div>
          <RequestTrackerList
            rows={workplaceRows}
            highlightId={sp.highlight}
            actionsById={actionsById}
            emptyTitle="No open workplace requests"
            emptyDescription="When someone requests leave, a swap, extra hours, a correction, or submits onboarding evidence, it shows here."
          />
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Roster gaps that need external cover. An approved request is not an approved hire — creating a job stays retry-safe on the normal pipeline. Approver must be separate from submitter unless the audited owner exception applies.
          </p>
          {!hiringRows.length ? (
            <EmptyState title="No recruitment requests" description="Open Schedule, review internal options, then request external cover for a gap." />
          ) : (
            <ul className="space-y-3">
              {hiringRows.map((r) => {
                const raw = (demoState?.recruitmentRequests ?? []).find((x) => x.id === r.id);
                return (
                  <li
                    key={r.id}
                    id={`tracked-${r.id}`}
                    className={`rounded-lg border border-border bg-surface px-4 py-3 ${sp.highlight === r.id ? "ring-1 ring-primary" : ""}`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={r.statusTone}>{r.status}</Badge>
                      <span className="font-medium">{r.subjectLabel}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Requester {r.requesterLabel} · Responsible {r.responsibleLabel}
                      {r.deadline ? ` · Intended start ${r.deadline.slice(0, 10)}` : ""}
                    </p>
                    <p className="mt-1 text-sm">
                      <span className="text-muted-foreground">Next: </span>
                      {r.nextAction}
                    </p>
                    {raw ? (
                      <div className="mt-2 space-y-1 text-sm">
                        <p>
                          <span className="font-medium">Internal review:</span> {raw.internalReviewSummary}
                        </p>
                        <p>
                          <span className="font-medium">Justification:</span> {raw.justification}
                        </p>
                        {raw.jobId ? (
                          <p>
                            <Link className="text-primary hover:underline" href={`/employer/jobs/${raw.jobId}`}>
                              Open linked job
                            </Link>
                          </p>
                        ) : null}
                        <RequestActions requestId={raw.id} status={raw.status} />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

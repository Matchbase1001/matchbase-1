import Link from "next/link";
import { TimesheetEmployerActions } from "@/components/workforce/actions";
import { XeroStatusPill } from "@/components/payroll/payroll-chrome";
import { formatHours } from "@/lib/payroll/display";
import {
  approvalDisplay,
  compactVarianceSignal,
  correctionDisplay,
  formatClockLabel,
  formatDeltaMinutes,
  type ScheduledActualComparison,
  type TimesheetReviewFlag,
} from "@/lib/workforce/timesheet-review";
import type { AttendanceCorrection, Timesheet } from "@/lib/domain/workforce";
import {
  employerPayRunHref,
  employerPayrollEmployeeHref,
  employerScheduleHref,
  questionRecordHref,
} from "@/lib/workforce/workplace-hrefs";

const FLAG_LABEL: Record<TimesheetReviewFlag, string> = {
  unrostered: "Unrostered",
  pending_correction: "Pending correction",
  schedule_variance: "Schedule variance",
  needs_re_review: "Needs re-review",
  returned: "Returned",
};

function VarianceRow({
  label,
  scheduled,
  actual,
  delta,
}: {
  label: string;
  scheduled: string;
  actual: string;
  delta: string;
}) {
  return (
    <tr className="border-t border-[#ebecf0] dark:border-border">
      <th scope="row" className="py-2 pr-3 text-left text-[13px] font-medium text-[#6b7785]">
        {label}
      </th>
      <td className="py-2 pr-3 text-[13px] text-[#172b4d] tabular-nums dark:text-foreground">{scheduled}</td>
      <td className="py-2 pr-3 text-[13px] text-[#172b4d] tabular-nums dark:text-foreground">{actual}</td>
      <td className="py-2 text-[13px] text-[#42526e] tabular-nums dark:text-muted-foreground">{delta}</td>
    </tr>
  );
}

export function TimesheetReviewEntryCard({
  timesheet,
  comparison,
  corrections,
  flags,
  names,
  timeZone,
  shiftHref,
}: {
  timesheet: Timesheet;
  comparison: ScheduledActualComparison;
  corrections: AttendanceCorrection[];
  flags: TimesheetReviewFlag[];
  names: {
    approvedBy?: string;
    snapshotApprovedBy?: string;
    correctionReviewers: Record<string, string | undefined>;
  };
  timeZone: string;
  shiftHref?: string;
}) {
  const approval = approvalDisplay(timesheet, {
    approvedBy: names.approvedBy,
    snapshotApprovedBy: names.snapshotApprovedBy,
  });
  const variance = compactVarianceSignal(comparison);
  const tz = timesheet.timezone || timeZone;

  return (
    <article className="border-b border-[#ebecf0] px-4 py-4 last:border-b-0 sm:px-5 dark:border-border">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">
              {timesheet.roleTitle} · {timesheet.workplaceLabel}
            </h3>
            <XeroStatusPill>{approval.currentLabel}</XeroStatusPill>
            {timesheet.source ? <XeroStatusPill>{timesheet.source}</XeroStatusPill> : null}
            {flags.map((f) => (
              <XeroStatusPill key={f}>{FLAG_LABEL[f]}</XeroStatusPill>
            ))}
          </div>
          <p className="mt-1 text-[13px] text-[#6b7785]">
            {formatClockLabel(timesheet.startsAt, tz)} – {formatClockLabel(timesheet.endsAt, tz)} ·{" "}
            {formatHours(comparison.payableHoursActual)}
            {variance ? ` · ${variance}` : ""}
          </p>
          {approval.historyLine ? (
            <p className="mt-1 text-[12px] text-[#6b7785]">{approval.historyLine}</p>
          ) : null}
          {approval.returnReason ? (
            <p className="mt-1 text-[12px] text-[#bf2600]">Return reason: {approval.returnReason}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TimesheetEmployerActions timesheetId={timesheet.id} status={timesheet.status} />
        </div>
      </div>

      <div className="mt-3 overflow-x-auto rounded-lg border border-[#ebecf0] dark:border-border">
        <table className="min-w-full text-[13px]">
          <thead className="bg-[#f4f5f7] text-[#6b7785] dark:bg-surface-subtle">
            <tr>
              <th className="px-3 py-2 text-left font-medium"> </th>
              <th className="px-3 py-2 text-left font-medium">Scheduled</th>
              <th className="px-3 py-2 text-left font-medium">Actual</th>
              <th className="px-3 py-2 text-left font-medium">Delta</th>
            </tr>
          </thead>
          <tbody className="px-3">
            <VarianceRow
              label="Start"
              scheduled={
                comparison.hasSchedule
                  ? formatClockLabel(comparison.scheduledStartsAt, tz)
                  : "No linked shift"
              }
              actual={formatClockLabel(comparison.actualStartsAt, tz)}
              delta={formatDeltaMinutes(comparison.startDeltaMinutes)}
            />
            <VarianceRow
              label="End"
              scheduled={
                comparison.hasSchedule
                  ? formatClockLabel(comparison.scheduledEndsAt, tz)
                  : "—"
              }
              actual={formatClockLabel(comparison.actualEndsAt, tz)}
              delta={formatDeltaMinutes(comparison.endDeltaMinutes)}
            />
            <VarianceRow
              label="Unpaid break"
              scheduled={
                comparison.scheduledBreakMinutes != null
                  ? `${comparison.scheduledBreakMinutes} min`
                  : "—"
              }
              actual={`${comparison.actualBreakMinutes} min`}
              delta={formatDeltaMinutes(comparison.breakDeltaMinutes)}
            />
            <VarianceRow
              label="Payable hours"
              scheduled={
                comparison.payableHoursScheduled != null
                  ? formatHours(comparison.payableHoursScheduled)
                  : "—"
              }
              actual={formatHours(comparison.payableHoursActual)}
              delta={
                comparison.payableHoursVariance == null
                  ? "—"
                  : comparison.payableHoursVariance === 0
                    ? "0 h"
                    : `${comparison.payableHoursVariance > 0 ? "+" : "−"}${formatHours(Math.abs(comparison.payableHoursVariance))}`
              }
            />
          </tbody>
        </table>
      </div>

      {corrections.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {corrections.map((c) => {
            const d = correctionDisplay(c, tz, names.correctionReviewers[c.reviewedBy ?? ""]);
            return (
              <li
                key={c.id}
                className="rounded-md border border-[#ebecf0] bg-[#fafbfc] px-3 py-2 dark:border-border dark:bg-surface-subtle"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[13px] font-medium text-[#172b4d] dark:text-foreground">Correction</p>
                  <XeroStatusPill>{d.statusLabel}</XeroStatusPill>
                </div>
                <p className="mt-0.5 text-[13px] text-[#42526e] dark:text-muted-foreground">{d.reason}</p>
                {d.proposedRange ? (
                  <p className="text-[12px] text-[#6b7785]">Proposed: {d.proposedRange}</p>
                ) : null}
                {d.reviewerLine ? <p className="text-[12px] text-[#6b7785]">{d.reviewerLine}</p> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-3 text-[13px]">
        {shiftHref ? (
          <Link href={shiftHref} className="font-medium text-[#0052cc] hover:underline dark:text-primary">
            Open shift
          </Link>
        ) : null}
        <Link
          href={employerPayrollEmployeeHref(timesheet.employeeId)}
          className="font-medium text-[#0052cc] hover:underline dark:text-primary"
        >
          Employee profile
        </Link>
        {timesheet.consumedByPayRunId ? (
          <Link
            href={employerPayRunHref({ payRunId: timesheet.consumedByPayRunId })}
            className="font-medium text-[#0052cc] hover:underline dark:text-primary"
          >
            Pay period
          </Link>
        ) : timesheet.reservedByPayRunId ? (
          <Link
            href={employerPayRunHref({ payRunId: timesheet.reservedByPayRunId })}
            className="font-medium text-[#0052cc] hover:underline dark:text-primary"
          >
            Draft pay period
          </Link>
        ) : null}
        <Link
          href={questionRecordHref({
            side: "employer",
            about: "timesheet",
            aboutId: timesheet.id,
            employeeId: timesheet.employeeId,
          })}
          className="font-medium text-[#0052cc] hover:underline dark:text-primary"
        >
          Question this record
        </Link>
      </div>
    </article>
  );
}

export function buildShiftHref(args: {
  shiftId?: string;
  assignmentId?: string;
  employeeId: string;
  week?: string;
}): string | undefined {
  if (!args.shiftId && !args.assignmentId) return undefined;
  return employerScheduleHref({
    shiftId: args.shiftId,
    assignmentId: args.assignmentId,
    employeeId: args.employeeId,
    week: args.week,
  });
}

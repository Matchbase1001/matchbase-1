import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { AvailabilityView } from "@/components/matching/availability-view";
import { aud, safeDateLabel } from "@/lib/payroll/display";
import { formatTeamDate } from "@/lib/workforce/team-list";
import { employerScheduleHref, weekMondayParam } from "@/lib/workforce/workplace-hrefs";
import type { LeaveRecord } from "@/lib/domain/workforce";
import type { WeeklyAvailability } from "@/lib/domain/types";

export function EmploymentPanel({
  employmentType,
  roleTitle,
  startDate,
  endDate,
  maxWeeklyHours,
  hourlyRateCents,
  canViewPayroll = false,
}: {
  employmentType: string;
  roleTitle: string;
  startDate: string;
  endDate?: string;
  maxWeeklyHours?: number;
  hourlyRateCents?: number;
  canViewPayroll?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Compensation details</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Field label="Worker type" htmlFor="worker-type">
          <Select id="worker-type" defaultValue={employmentType} disabled>
            <option value="full_time">Full time</option>
            <option value="part_time">Part time</option>
            <option value="casual">Casual</option>
          </Select>
        </Field>
        <Field label="Title" htmlFor="role-title">
          <Input id="role-title" defaultValue={roleTitle} readOnly />
        </Field>
        <Field label="Employment start" htmlFor="start-date">
          <Input id="start-date" defaultValue={formatTeamDate(startDate)} readOnly />
        </Field>
        <Field label="Employment end" htmlFor="end-date">
          <Input id="end-date" defaultValue={endDate ? formatTeamDate(endDate) : ""} placeholder="—" readOnly />
        </Field>
        <Field label="Standard hours" htmlFor="hours" hint="Per week">
          <Input id="hours" defaultValue={maxWeeklyHours != null ? String(maxWeeklyHours) : ""} readOnly />
        </Field>
        {canViewPayroll ? (
          <Field label="Hourly rate" htmlFor="rate">
            <Input id="rate" defaultValue={hourlyRateCents != null ? aud(hourlyRateCents) : "—"} readOnly />
          </Field>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function HistoryPanel({
  lastLoginAt,
  assignments,
  events,
}: {
  lastLoginAt?: string;
  assignments: { id: string; shiftId?: string; shiftLabel: string; startsAt: string; endsAt: string; status: string }[];
  events: { id: string; label: string; at: string; detail?: string }[];
}) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Employment timeline</CardTitle>
        </CardHeader>
        <CardContent>
          {!events.length ? (
            <p className="text-sm text-muted-foreground">Key employment milestones will appear here.</p>
          ) : (
            <ol className="relative space-y-4 border-l border-border pl-5">
              {events.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute top-1.5 -left-[1.4rem] size-2.5 rounded-full bg-primary" aria-hidden />
                  <p className="text-sm font-medium">{e.label}</p>
                  {e.detail ? <p className="text-sm text-muted-foreground">{e.detail}</p> : null}
                  <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">{safeDateLabel(e.at)}</p>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent activity</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Last login: <span className="text-foreground tabular-nums">{formatTeamDate(lastLoginAt)}</span>
          </p>
          {assignments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No recent shifts yet.</p>
          ) : (
            <div className="rounded-xl border border-border bg-surface">
              <Table>
                <THead>
                  <TR>
                    <TH>Shift</TH>
                    <TH>Starts</TH>
                    <TH>Ends</TH>
                    <TH>Status</TH>
                  </TR>
                </THead>
                <TBody>
                  {assignments.map((a) => (
                    <TR key={a.id}>
                      <TD>
                        {a.shiftId ? (
                          <Link
                            href={employerScheduleHref({ shiftId: a.shiftId, assignmentId: a.id, week: weekMondayParam(a.startsAt) })}
                            className="font-medium text-primary hover:underline"
                          >
                            {a.shiftLabel}
                          </Link>
                        ) : (
                          a.shiftLabel
                        )}
                      </TD>
                      <TD className="tabular-nums text-muted-foreground">{safeDateLabel(a.startsAt)}</TD>
                      <TD className="tabular-nums text-muted-foreground">{safeDateLabel(a.endsAt)}</TD>
                      <TD>
                        <Badge tone="outline" className="capitalize">
                          {a.status}
                        </Badge>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function TimeOffPanel({ leave }: { leave: LeaveRecord[] }) {
  if (!leave.length) {
    return <EmptyState title="No time off recorded" description="Leave and unavailable periods will appear here." />;
  }
  return (
    <div className="rounded-xl border border-border bg-surface">
      <Table>
        <THead>
          <TR>
            <TH>Type</TH>
            <TH>From</TH>
            <TH>To</TH>
            <TH>Status</TH>
          </TR>
        </THead>
        <TBody>
          {leave.map((l) => (
            <TR key={l.id}>
              <TD className="capitalize">{l.kind.replaceAll("_", " ")}</TD>
              <TD className="tabular-nums">{safeDateLabel(l.startsAt)}</TD>
              <TD className="tabular-nums">{safeDateLabel(l.endsAt)}</TD>
              <TD>
                <Badge tone={l.status === "approved" ? "positive" : l.status === "declined" ? "danger" : "warning"} className="capitalize">
                  {l.status}
                </Badge>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

export function NotesPanel({ notes }: { notes: { id: string; body: string; authorName: string; createdAt: string }[] }) {
  if (!notes.length) {
    return <EmptyState title="No notes yet" description="Internal notes about this team member will show here." />;
  }
  return (
    <ul className="space-y-3">
      {notes.map((n) => (
        <li key={n.id} className="rounded-xl border border-border bg-surface p-4">
          <p className="text-sm whitespace-pre-wrap">{n.body}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            {n.authorName} · {safeDateLabel(n.createdAt)}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function FormsPanel({ files }: { files: { id: string; name: string; uploadedAt: string }[] }) {
  if (!files.length) {
    return <EmptyState title="No forms on file" description="Onboarding and compliance forms will list here." />;
  }
  return (
    <div className="rounded-xl border border-border bg-surface">
      <Table>
        <THead>
          <TR>
            <TH>Form</TH>
            <TH>Uploaded</TH>
          </TR>
        </THead>
        <TBody>
          {files.map((f) => (
            <TR key={f.id}>
              <TD>{f.name}</TD>
              <TD className="tabular-nums text-muted-foreground">{safeDateLabel(f.uploadedAt)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

export function AvailabilityPanel({
  availability,
  updatedAt,
}: {
  availability?: WeeklyAvailability;
  updatedAt?: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Availability</CardTitle>
        <p className="text-sm text-muted-foreground">
          Submitted by the worker in My work. Used when scheduling — proposing outside these times asks them to confirm.
          {updatedAt ? ` Last updated ${formatTeamDate(updatedAt)}.` : ""}
        </p>
      </CardHeader>
      <CardContent>
        {!availability ? (
          <EmptyState title="No availability submitted" description="When this person updates availability in Teams → My work, it appears here automatically." />
        ) : (
          <AvailabilityView availability={availability} />
        )}
      </CardContent>
    </Card>
  );
}

export function PayslipsPanel({
  slips,
}: {
  slips: { id: string; payDate: string; netCents: number; status: string }[];
}) {
  if (!slips.length) {
    return <EmptyState title="No payslips yet" description="When pay runs finalise, slips for this person will show here." />;
  }
  return (
    <div className="rounded-xl border border-border bg-surface">
      <Table>
        <THead>
          <TR>
            <TH>Pay date</TH>
            <TH>Net pay</TH>
            <TH>Status</TH>
          </TR>
        </THead>
        <TBody>
          {slips.map((s) => (
            <TR key={s.id}>
              <TD className="tabular-nums">{safeDateLabel(s.payDate)}</TD>
              <TD className="tabular-nums">{aud(s.netCents)}</TD>
              <TD>
                <Badge tone="outline" className="capitalize">
                  {s.status}
                </Badge>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

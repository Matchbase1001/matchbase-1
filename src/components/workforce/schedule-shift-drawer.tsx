"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent } from "@/components/ui/overlay";
import {
  AssignButton,
  ConfirmAssignmentButton,
  CoverPlanPanel,
  EditShiftForm,
  ShiftActions,
} from "@/components/workforce/actions";
import { employerTeamHref, employerTeamMessagesHref } from "@/lib/workforce/workplace-hrefs";

export type ScheduleDrawerAssignment = {
  id: string;
  employeeId: string;
  employeeName: string;
  userId?: string;
  status: string;
  version: number;
  startsAt: string;
  endsAt: string;
  plannedBreaks?: { startsAt: string; endsAt: string; paid: boolean; kind?: "rest" | "meal" }[];
  breakPlanNote?: string;
};

export type ScheduleDrawerOption = {
  employeeId: string;
  name: string;
  status: string;
  reasons: string[];
  costCentsEstimate?: number;
};

export type ScheduleDrawerShift = {
  id: string;
  revision: number;
  workplaceId: string;
  workplaceLabel: string;
  roleTitle: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  requiredHeadcount: number;
  status: string;
  breaks: { startsAt: string; endsAt: string; paid: boolean; kind?: "rest" | "meal" }[];
  breakPlanNote?: string;
  hasGap: boolean;
  peakShort: number;
  uncoveredWorkerMinutes: number;
  segments: { startsAt: string; endsAt: string; assigned: number; required: number; missing: number }[];
  assignments: ScheduleDrawerAssignment[];
  options: ScheduleDrawerOption[];
};

const fmt = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-AU", {
    timeZone: tz,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

function formatUncoveredHours(minutes: number) {
  if (minutes <= 0) return "0h uncovered";
  const hours = minutes / 60;
  const rounded = hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10;
  return `${rounded}h uncovered`;
}

export function ScheduleShiftDrawer({
  shift,
  workplaces,
  canEdit,
  weekMonday,
}: {
  shift: ScheduleDrawerShift | null;
  workplaces: { id: string; label: string }[];
  canEdit: boolean;
  weekMonday: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const open = Boolean(shift);

  function close() {
    const params = new URLSearchParams(sp.toString());
    params.delete("shiftId");
    params.delete("assignmentId");
    if (!params.get("week")) params.set("week", weekMonday);
    const q = params.toString();
    router.replace(q ? `${pathname}?${q}` : pathname);
  }

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) close(); }}>
      {shift ? (
        <SheetContent
          title={`${shift.roleTitle} · ${shift.workplaceLabel}`}
          description={`${fmt(shift.startsAt, shift.timezone)} – ${fmt(shift.endsAt, shift.timezone)} · needs ${shift.requiredHeadcount}`}
          className="max-w-lg"
        >
          <div className="space-y-5 px-5 py-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone={shift.status === "published" ? "positive" : "neutral"}>{shift.status}</Badge>
              {shift.hasGap ? (
                <Badge tone="danger">
                  {shift.peakShort} short · {formatUncoveredHours(shift.uncoveredWorkerMinutes)}
                </Badge>
              ) : (
                <Badge tone="positive">Fully covered</Badge>
              )}
            </div>

            <ul className="space-y-1 text-sm">
              {shift.segments.map((s) => (
                <li key={s.startsAt}>
                  {fmt(s.startsAt, shift.timezone)} – {fmt(s.endsAt, shift.timezone)}: {s.assigned}/{s.required} assigned
                  {s.missing ? ` — missing ${s.missing}` : ""}
                </li>
              ))}
            </ul>

            {shift.breaks.length || shift.breakPlanNote ? (
              <div>
                <p className="mb-1 text-sm font-semibold">Planned breaks</p>
                {shift.breakPlanNote ? <p className="mb-1 text-sm text-muted-foreground">{shift.breakPlanNote}</p> : null}
                {shift.breaks.length ? (
                  <ul className="space-y-1 text-sm text-muted-foreground">
                    {shift.breaks.map((b, i) => (
                      <li key={`${b.startsAt}-${i}`}>
                        {fmt(b.startsAt, shift.timezone)} – {fmt(b.endsAt, shift.timezone)}
                        {b.kind === "meal" ? " · meal" : b.kind === "rest" ? " · rest" : ""}
                        {b.paid ? " · paid" : " · unpaid"}
                        {" · planned, not recorded as taken"}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {canEdit ? (
              <div className="space-y-2">
                <ShiftActions shiftId={shift.id} status={shift.status} revision={shift.revision} />
                <EditShiftForm shift={shift} workplaces={workplaces} />
              </div>
            ) : null}

            {shift.assignments.length ? (
              <div>
                <p className="mb-2 text-sm font-semibold">Cover pipeline</p>
                <p className="mb-2 text-xs text-muted-foreground">Only confirmed cover reduces the gap. Confirm does not auto-approve pay.</p>
                <ul className="space-y-2 text-sm">
                  {shift.assignments.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-2 py-1.5">
                      <Link href={employerTeamHref({ employeeId: a.employeeId })} className="font-medium hover:underline">
                        {a.employeeName}
                      </Link>
                      <Badge tone={a.status === "confirmed" ? "positive" : "warning"}>{a.status}</Badge>
                      <span className="text-muted-foreground">
                        {fmt(a.startsAt, shift.timezone)} – {fmt(a.endsAt, shift.timezone)}
                      </span>
                      {canEdit && a.status === "accepted" ? <ConfirmAssignmentButton assignmentId={a.id} version={a.version} /> : null}
                      {a.status === "proposed" ? <span className="text-muted-foreground">waiting for response</span> : null}
                      {a.userId ? (
                        <Link href={employerTeamMessagesHref({ employeeId: a.employeeId })} className="text-primary hover:underline">
                          Message
                        </Link>
                      ) : null}
                      {a.plannedBreaks?.length ? (
                        <span className="basis-full text-muted-foreground">
                          {a.plannedBreaks
                            .map((b) => `${Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000)} min ${b.paid ? "paid" : "unpaid"} ${b.kind === "meal" ? "meal" : "rest"}`)
                            .join(" + ")}
                          {" · planned, not recorded as taken"}
                        </span>
                      ) : a.breakPlanNote ? (
                        <span className="basis-full text-muted-foreground">{a.breakPlanNote}</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {shift.hasGap ? <CoverPlanPanel shiftId={shift.id} /> : null}

            {shift.hasGap ? (
              <div>
                <p className="mb-2 text-sm font-semibold">Internal options</p>
                <p className="mb-2 text-xs text-muted-foreground">
                  Availability is shown per person. You can still propose outside submitted times — the worker is asked to confirm.
                </p>
                <ul className="space-y-1.5 text-sm">
                  {shift.options.map((o) => {
                    const canPropose = o.status === "eligible_full" || o.status === "eligible_partial";
                    const hardBlock = o.reasons.some((r) =>
                      /Employment dates|not active|Not assigned to this workplace|Missing required skill|Approved leave|overlapping shift|Weekly maximum/i.test(r),
                    );
                    const availabilityOnlyIssue =
                      o.status === "needs_confirmation" ||
                      o.status === "unverified" ||
                      (o.status === "unavailable" &&
                        o.reasons.some((r) => /availability|outside|unconfirmed|not confirmed|No availability|finish time/i.test(r)));
                    const canProposeOutside = !canPropose && !hardBlock && availabilityOnlyIssue;
                    return (
                      <li key={o.employeeId} className="flex flex-wrap items-center gap-2">
                        <Link href={employerTeamHref({ employeeId: o.employeeId, tab: "availability" })} className="font-medium hover:underline">
                          {o.name}
                        </Link>
                        <Badge tone={o.status === "eligible_full" ? "positive" : o.status === "unavailable" && hardBlock ? "danger" : "warning"}>
                          {o.status.replaceAll("_", " ")}
                        </Badge>
                        <span className="text-muted-foreground">
                          {o.reasons.join("; ")}
                          {o.costCentsEstimate ? ` · est. $${(o.costCentsEstimate / 100).toFixed(2)}` : ""}
                        </span>
                        {canEdit && canPropose ? <AssignButton shiftId={shift.id} employeeId={o.employeeId} label="Propose cover" /> : null}
                        {canEdit && !canPropose && canProposeOutside && !hardBlock ? (
                          <AssignButton shiftId={shift.id} employeeId={o.employeeId} label="Propose anyway" allowOutsideAvailability />
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        </SheetContent>
      ) : null}
    </Sheet>
  );
}

"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CreateShiftSheet } from "@/components/workforce/create-shift-sheet";
import { ScheduleWeekToolbar } from "@/components/workforce/schedule-week-toolbar";
import type { DraftCoverageAssignment, DraftCoveragePerson } from "@/lib/workforce/draft-people";
import { restoreCreateTriggerFocus } from "@/components/workforce/schedule-create-focus";
import { copyRosterWeek } from "@/server/actions/workforce";

export function ScheduleSecondaryActions({
  workplaces,
  canEdit,
  weekMonday,
  defaultDate,
  defaultStart,
  defaultEnd,
  openCreate,
  workplaceId,
  createForEmployee,
  timezone,
  industry,
  breakRules,
  teamMembers,
  coverageTeam = [],
  coverageAssignments = [],
  canSearchTalent = false,
  gapsOnly = false,
  roles = [],
  role,
  status,
  q,
}: {
  workplaces: { id: string; label: string }[];
  canEdit: boolean;
  weekMonday: string;
  weekEnd: string;
  defaultDate?: string;
  defaultStart?: string;
  defaultEnd?: string;
  /** Open create panel from empty-cell deep link (`view=new`). */
  openCreate?: boolean;
  workplaceId?: string;
  createForEmployee?: {
    id: string;
    fullName: string;
    roleTitle: string;
    availabilitySummary?: string;
    instrumentConfirmation?: import("@/lib/workforce/break-planning-view").BreakPlanningConfirmation | null;
    arrangementChanges?: import("@/lib/workforce/break-planning-view").BreakPlanningChange[];
  } | null;
  timezone?: string;
  industry?: string;
  /** Workplace industry award and owner meal length, for the shift form's break preview. */
  breakRules?: { industryId: string | null; unpaidMealMinutes: number | null };
  teamMembers?: {
    id: string;
    fullName: string;
    roleTitle: string;
    instrumentConfirmation?: import("@/lib/workforce/break-planning-view").BreakPlanningConfirmation | null;
    arrangementChanges?: import("@/lib/workforce/break-planning-view").BreakPlanningChange[];
  }[];
  coverageTeam?: DraftCoveragePerson[];
  coverageAssignments?: DraftCoverageAssignment[];
  canSearchTalent?: boolean;
  gapsOnly?: boolean;
  roles?: string[];
  role?: string;
  status?: string;
  q?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [createOpen, setCreateOpen] = useState(Boolean(openCreate && canEdit));
  const [copyPending, startCopy] = useTransition();
  const newShiftRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);

  useEffect(() => {
    if (openCreate && canEdit) setCreateOpen(true);
  }, [openCreate, canEdit, createForEmployee?.id, defaultDate]);

  useEffect(() => () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
  }, []);

  function closeCreate() {
    setCreateOpen(false);
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    closeTimer.current = window.setTimeout(() => {
      const params = new URLSearchParams(sp.toString());
      params.delete("view");
      params.delete("employeeId");
      params.delete("start");
      params.delete("end");
      if (!params.get("week")) params.set("week", weekMonday);
      const q = params.toString();
      router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
      window.setTimeout(() => {
        if (!restoreCreateTriggerFocus()) {
          const button = newShiftRef.current?.querySelector("button");
          if (button instanceof HTMLButtonElement) button.focus({ preventScroll: true });
        }
      }, 50);
    }, reduce ? 0 : 280);
  }

  const newShift = canEdit ? (
    <div ref={newShiftRef}>
      <Button type="button" size="sm" className="rounded-lg px-3" onClick={() => setCreateOpen(true)}>
        <Plus /> New shift
      </Button>
    </div>
  ) : null;

  const copyWeek = canEdit ? (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      className="h-10 rounded-xl px-3"
      disabled={copyPending}
      onClick={() =>
        startCopy(async () => {
          const res = await copyRosterWeek(weekMonday);
          if (res.ok && res.data) {
            toast.success(`Copied ${res.data.created} draft shift${res.data.created === 1 ? "" : "s"} to next week`);
            router.replace(`/employer/roster?week=${res.data.nextWeekMonday}`);
            router.refresh();
          } else if (!res.ok) toast.error(res.error);
          else toast.error("Could not copy week");
        })
      }
    >
      {copyPending ? "Copying…" : "Copy week"}
    </Button>
  ) : null;

  return (
    <div className="mb-4">
      <ScheduleWeekToolbar
        weekMonday={weekMonday}
        workplaces={workplaces}
        workplaceId={workplaceId}
        gapsOnly={gapsOnly}
        roles={roles}
        role={role}
        status={status}
        q={q}
        timeZone={timezone}
        newShift={newShift}
        copyWeek={copyWeek}
      />

      {canEdit ? <CreateShiftSheet
        key={`${createForEmployee?.id ?? "open"}-${defaultDate ?? ""}-${defaultStart ?? ""}-${defaultEnd ?? ""}`}
        open={createOpen}
        onOpenChange={(next) => {
          if (!next) closeCreate();
          else setCreateOpen(true);
        }}
        workplaces={workplaces}
        timezone={timezone}
        weekMonday={weekMonday}
        defaultDate={defaultDate || weekMonday}
        defaultWorkplaceId={workplaceId}
        defaultStart={defaultStart || "09:00"}
        defaultEnd={defaultEnd || "17:00"}
        employeeId={createForEmployee?.id}
        employeeName={createForEmployee?.fullName}
        employeeRole={createForEmployee?.roleTitle}
        availabilitySummary={createForEmployee?.availabilitySummary}
        industry={industry}
        breakRules={breakRules}
        instrumentConfirmation={createForEmployee?.instrumentConfirmation}
        arrangementChanges={createForEmployee?.arrangementChanges}
        teamMembers={teamMembers}
        coverageTeam={coverageTeam}
        coverageAssignments={coverageAssignments}
        canSearchTalent={canSearchTalent}
      /> : null}
    </div>
  );
}

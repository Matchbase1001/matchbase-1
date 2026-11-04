"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/overlay";
import { CreateShiftForm, RosterDraftPanel } from "@/components/workforce/actions";
import { copyRosterWeek } from "@/server/actions/workforce";
import { ScheduleTemplatesPanel, type ScheduleTemplateListItem } from "@/components/workforce/schedule-templates-panel";
import { ScheduleBulkEditSheet } from "@/components/workforce/schedule-bulk-edit-sheet";
import { ScheduleSwapPanel, type ScheduleSwapListItem } from "@/components/workforce/schedule-swap-panel";
import { useScheduleSelection } from "@/components/workforce/schedule-selection";

type Panel = "templates" | "draft" | "swap" | null;

export function ScheduleSecondaryActions({
  workplaces,
  canEdit,
  weekMonday,
  weekEnd,
  defaultDate,
  defaultStart,
  defaultEnd,
  openCreate,
  templates,
  filterShiftIds,
  swaps,
  highlightSwapId,
  openSwap,
  workplaceId,
  createForEmployee,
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
  templates: ScheduleTemplateListItem[];
  filterShiftIds: string[];
  swaps: ScheduleSwapListItem[];
  highlightSwapId?: string;
  openSwap?: boolean;
  workplaceId?: string;
  createForEmployee?: { id: string; fullName: string; roleTitle: string; availabilitySummary?: string } | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const { selectionMode, setSelectionMode, selectedCount } = useScheduleSelection();
  const [panel, setPanel] = useState<Panel>(openSwap ? "swap" : null);
  const [createOpen, setCreateOpen] = useState(Boolean(openCreate && canEdit));
  const [bulkOpen, setBulkOpen] = useState(false);
  const [copyPending, startCopy] = useTransition();
  const createAnchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (openCreate && canEdit) setCreateOpen(true);
  }, [openCreate, canEdit, createForEmployee?.id, defaultDate]);

  function toggle(next: Panel) {
    setPanel((cur) => (cur === next ? null : next));
  }

  function closeCreate() {
    setCreateOpen(false);
    const params = new URLSearchParams(sp.toString());
    params.delete("view");
    params.delete("employeeId");
    params.delete("start");
    params.delete("end");
    // Keep week / date / workplace so the grid position is preserved.
    if (!params.get("week")) params.set("week", weekMonday);
    const q = params.toString();
    router.replace(q ? `${pathname}?${q}` : pathname);
  }

  if (!canEdit) return null;

  return (
    <div className="mb-4 space-y-3" ref={createAnchorRef}>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={createOpen ? "primary" : "secondary"}
          onClick={() => setCreateOpen(true)}
        >
          New shift
        </Button>
        <Button type="button" size="sm" variant={panel === "draft" ? "primary" : "secondary"} onClick={() => toggle("draft")}>
          Generate draft
        </Button>
        <Button type="button" size="sm" variant={panel === "templates" ? "primary" : "secondary"} onClick={() => toggle("templates")}>
          Templates
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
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
          {copyPending ? "Copying…" : "Copy week →"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={selectionMode || bulkOpen ? "primary" : "secondary"}
          onClick={() => {
            if (!selectionMode) setSelectionMode(true);
            setBulkOpen(true);
          }}
        >
          Bulk edit{selectedCount ? ` (${selectedCount})` : ""}
        </Button>
        <Button type="button" size="sm" variant={panel === "swap" ? "primary" : "secondary"} onClick={() => toggle("swap")}>
          Swap{swaps.some((s) => s.status === "requested" || s.status === "accepted") ? " ·" : ""}
        </Button>
        {selectionMode ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setSelectionMode(false)}>
            Done selecting
          </Button>
        ) : null}
      </div>

      <Sheet open={createOpen} onOpenChange={(next) => { if (!next) closeCreate(); else setCreateOpen(true); }}>
        <SheetContent title="Create shift" description="Preserve the selected date, location and worker when scheduling." className="max-w-lg">
          <div className="space-y-3 px-5 py-4">
            {createForEmployee ? (
              <p className="text-sm text-muted-foreground">
                Creating for <span className="font-semibold text-foreground">{createForEmployee.fullName}</span>
                {createForEmployee.roleTitle ? ` · ${createForEmployee.roleTitle}` : ""}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Unassigned draft — appears in the selected day once created. Assign a worker to keep it on their row.</p>
            )}
            <CreateShiftForm
              key={`${createForEmployee?.id ?? "open"}-${defaultDate ?? ""}-${defaultStart ?? ""}-${defaultEnd ?? ""}`}
              workplaces={workplaces}
              defaultDate={defaultDate || weekMonday}
              defaultWorkplaceId={workplaceId}
              defaultStart={defaultStart || "09:00"}
              defaultEnd={defaultEnd || "17:00"}
              employeeId={createForEmployee?.id}
              employeeName={createForEmployee?.fullName}
              employeeRole={createForEmployee?.roleTitle}
              availabilitySummary={createForEmployee?.availabilitySummary}
              weekMonday={weekMonday}
              onCreated={closeCreate}
            />
          </div>
        </SheetContent>
      </Sheet>

      {panel === "draft" ? (
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="mb-1 text-sm font-semibold">Generate draft</p>
          <p className="mb-3 text-xs text-muted-foreground">
            Builds proposals from demand, availability, leave and conditions. Confirmation stays separate. Suggested range: {weekMonday} – {weekEnd}.
          </p>
          <RosterDraftPanel canEdit={canEdit} defaultFrom={weekMonday} defaultTo={weekEnd} />
        </div>
      ) : null}

      {panel === "templates" ? (
        <div className="rounded-xl border border-border bg-surface p-4">
          <ScheduleTemplatesPanel
            templates={templates}
            weekMonday={weekMonday}
            workplaceId={workplaceId}
          />
        </div>
      ) : null}

      {panel === "swap" ? (
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="mb-3 text-sm font-semibold">Swap / cover</p>
          <ScheduleSwapPanel swaps={swaps} highlightId={highlightSwapId} />
        </div>
      ) : null}

      <ScheduleBulkEditSheet open={bulkOpen} onOpenChange={setBulkOpen} filterShiftIds={filterShiftIds} />
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CreateShiftForm, RosterDraftPanel } from "@/components/workforce/actions";
import { copyRosterWeek } from "@/server/actions/workforce";
import { ScheduleTemplatesPanel, type ScheduleTemplateListItem } from "@/components/workforce/schedule-templates-panel";
import { ScheduleBulkEditSheet } from "@/components/workforce/schedule-bulk-edit-sheet";
import { ScheduleSwapPanel, type ScheduleSwapListItem } from "@/components/workforce/schedule-swap-panel";
import { useScheduleSelection } from "@/components/workforce/schedule-selection";

type Panel = "new" | "templates" | "draft" | "swap" | null;

export function ScheduleSecondaryActions({
  workplaces,
  canEdit,
  weekMonday,
  weekEnd,
  defaultDate,
  openCreate,
  templates,
  filterShiftIds,
  swaps,
  highlightSwapId,
  openSwap,
  workplaceId,
}: {
  workplaces: { id: string; label: string }[];
  canEdit: boolean;
  weekMonday: string;
  weekEnd: string;
  defaultDate?: string;
  /** Open create panel from empty-cell deep link (`view=new`). */
  openCreate?: boolean;
  templates: ScheduleTemplateListItem[];
  filterShiftIds: string[];
  swaps: ScheduleSwapListItem[];
  highlightSwapId?: string;
  openSwap?: boolean;
  workplaceId?: string;
}) {
  const router = useRouter();
  const { selectionMode, setSelectionMode, selectedCount } = useScheduleSelection();
  const [panel, setPanel] = useState<Panel>(openCreate && canEdit ? "new" : openSwap ? "swap" : null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [copyPending, startCopy] = useTransition();

  function toggle(next: Panel) {
    setPanel((cur) => (cur === next ? null : next));
  }

  if (!canEdit) return null;

  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant={panel === "new" ? "primary" : "secondary"} onClick={() => toggle("new")}>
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

      {panel === "new" ? (
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="mb-3 text-sm font-semibold">Create shift</p>
          <CreateShiftForm workplaces={workplaces} defaultDate={defaultDate || weekMonday} />
        </div>
      ) : null}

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

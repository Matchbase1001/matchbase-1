"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Sheet, SheetContent } from "@/components/ui/overlay";
import { applyBulkShiftEdit, previewBulkShiftEdit } from "@/server/actions/schedule-ops";
import type { BulkShiftEditOp } from "@/lib/workforce/bulk-shift-edit";
import { useScheduleSelection } from "@/components/workforce/schedule-selection";

type OpKind = "set_times" | "set_role" | "cancel" | "publish_drafts";

export function ScheduleBulkEditSheet({
  open,
  onOpenChange,
  filterShiftIds,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When selection is empty, bulk edit can target the current filter set. */
  filterShiftIds: string[];
}) {
  const router = useRouter();
  const { selectedShiftIds, selectedCount, clear, selectMany } = useScheduleSelection();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<OpKind>("set_role");
  const [roleTitle, setRoleTitle] = useState("");
  const [startMinutes, setStartMinutes] = useState(9 * 60);
  const [endMinutes, setEndMinutes] = useState(17 * 60);
  const [atomic, setAtomic] = useState(true);
  const [previewLines, setPreviewLines] = useState<string[]>([]);

  const scopeIds = useMemo(() => {
    if (selectedCount > 0) return [...selectedShiftIds];
    return filterShiftIds;
  }, [selectedCount, selectedShiftIds, filterShiftIds]);

  const scopeLabel =
    selectedCount > 0
      ? `${selectedCount} selected shift${selectedCount === 1 ? "" : "s"}`
      : `${filterShiftIds.length} shift${filterShiftIds.length === 1 ? "" : "s"} in current filters`;

  function buildOp(): BulkShiftEditOp | null {
    if (kind === "set_role") {
      if (!roleTitle.trim()) return null;
      return { kind: "set_role", roleTitle: roleTitle.trim() };
    }
    if (kind === "cancel") return { kind: "cancel" };
    if (kind === "publish_drafts") return { kind: "publish_drafts" };
    return { kind: "set_times", startMinutes, endMinutes };
  }

  function runPreview() {
    const op = buildOp();
    if (!op) {
      toast.error("Choose a valid change first.");
      return;
    }
    if (!scopeIds.length) {
      toast.error("No shifts in scope.");
      return;
    }
    start(async () => {
      const res = await previewBulkShiftEdit({ shiftIds: scopeIds, op });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const d = res.data!;
      setPreviewLines([
        `${d.wouldSucceed} would succeed · ${d.wouldFail} would fail`,
        ...d.items.filter((i) => !i.ok).slice(0, 8).map((i) => `${i.shiftId}: ${i.error}`),
      ]);
    });
  }

  function apply() {
    const op = buildOp();
    if (!op) {
      toast.error("Choose a valid change first.");
      return;
    }
    if (!scopeIds.length) {
      toast.error("No shifts in scope.");
      return;
    }
    start(async () => {
      const res = await applyBulkShiftEdit({ shiftIds: scopeIds, op, atomic });
      if (res.ok && res.data) {
        toast.success(
          atomic
            ? `Bulk edit applied to ${res.data.succeeded} shift${res.data.succeeded === 1 ? "" : "s"}`
            : `Updated ${res.data.succeeded}, failed ${res.data.failed}`,
        );
        clear();
        onOpenChange(false);
        router.refresh();
      } else if (!res.ok) toast.error(res.error);
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent title="Bulk edit" description="Change times, role, cancel, or publish drafts. Atomic mode rolls back on any failure." side="right">
        <div className="space-y-4 text-sm">
          <div className="rounded-lg border border-border bg-surface-subtle px-3 py-2">
            <p className="font-medium">Scope</p>
            <p className="text-xs text-muted-foreground">{scopeLabel}</p>
            {selectedCount === 0 && filterShiftIds.length > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="mt-1"
                onClick={() => selectMany(filterShiftIds)}
              >
                Select all in filters
              </Button>
            ) : null}
          </div>

          <Field label="Action" htmlFor="bulk-kind">
            <Select id="bulk-kind" value={kind} onChange={(e) => setKind(e.target.value as OpKind)}>
              <option value="set_role">Change role title</option>
              <option value="set_times">Change times</option>
              <option value="publish_drafts">Publish drafts</option>
              <option value="cancel">Cancel shifts</option>
            </Select>
          </Field>

          {kind === "set_role" ? (
            <Field label="New role title" htmlFor="bulk-role">
              <Input id="bulk-role" value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} />
            </Field>
          ) : null}

          {kind === "set_times" ? (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Start (minutes from midnight)" htmlFor="bulk-start">
                <Input
                  id="bulk-start"
                  type="number"
                  value={startMinutes}
                  onChange={(e) => setStartMinutes(Number(e.target.value))}
                />
              </Field>
              <Field label="End (minutes from midnight)" htmlFor="bulk-end">
                <Input id="bulk-end" type="number" value={endMinutes} onChange={(e) => setEndMinutes(Number(e.target.value))} />
              </Field>
            </div>
          ) : null}

          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={atomic} onChange={(e) => setAtomic(e.target.checked)} />
            Atomic (all-or-nothing)
          </label>

          {previewLines.length ? (
            <ul className="space-y-1 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
              {previewLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" disabled={pending} onClick={runPreview}>
              Preview
            </Button>
            <Button type="button" disabled={pending || !scopeIds.length} onClick={apply}>
              Confirm bulk edit
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

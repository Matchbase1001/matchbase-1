"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Field, Textarea } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import {
  applyScheduleTemplate,
  createScheduleTemplate,
  previewApplyScheduleTemplate,
} from "@/server/actions/schedule-ops";

export type ScheduleTemplateListItem = {
  id: string;
  name: string;
  description?: string;
  slotCount: number;
  sourceWeekMonday?: string;
};

export function ScheduleTemplatesPanel({
  templates,
  weekMonday,
  workplaceId,
}: {
  templates: ScheduleTemplateListItem[];
  weekMonday: string;
  workplaceId?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewTemplateId, setPreviewTemplateId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    creatable: number;
    skipped: number;
    conflicts: { slotIndex: number; reason: string; existingShiftId: string }[];
    softConflicts: { slotIndex: number; reason: string; existingShiftId: string }[];
    planned: { startsAt: string; endsAt: string; roleTitle: string; workplaceLabel: string }[];
  } | null>(null);

  function saveFromWeek() {
    start(async () => {
      const res = await createScheduleTemplate({
        name: name || `Week of ${weekMonday}`,
        description,
        weekMonday,
        workplaceId,
      });
      if (res.ok) {
        toast.success("Template saved from this week");
        setName("");
        setDescription("");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  function openPreview(templateId: string) {
    start(async () => {
      const res = await previewApplyScheduleTemplate({
        templateId,
        weekMonday,
        workplaceId,
        mode: "draft_only",
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setPreviewTemplateId(templateId);
      setPreview(res.data!);
      setPreviewOpen(true);
    });
  }

  function applyPreview() {
    if (!previewTemplateId) return;
    start(async () => {
      const res = await applyScheduleTemplate({
        templateId: previewTemplateId,
        weekMonday,
        workplaceId,
        mode: "draft_only",
      });
      if (res.ok && res.data) {
        toast.success(
          `Created ${res.data.created} draft shift${res.data.created === 1 ? "" : "s"}${
            res.data.skipped ? ` · skipped ${res.data.skipped} published conflict${res.data.skipped === 1 ? "" : "s"}` : ""
          }. Publish separately when ready.`,
        );
        setPreviewOpen(false);
        setPreview(null);
        router.refresh();
      } else if (!res.ok) toast.error(res.error);
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-1 text-sm font-semibold">Templates</p>
        <p className="mb-3 text-xs text-muted-foreground">
          Save this week&apos;s pattern, then apply to another week as <span className="font-medium text-foreground">drafts</span> only.
          Published shifts are never overwritten — conflicts are skipped.
        </p>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <Field label="Name" htmlFor="tpl-name">
            <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={`Week of ${weekMonday}`} />
          </Field>
          <div className="flex items-end">
            <Button type="button" size="sm" disabled={pending} onClick={saveFromWeek}>
              {pending ? "Saving…" : "Create from current week"}
            </Button>
          </div>
        </div>
        <Field label="Description (optional)" htmlFor="tpl-desc" className="mt-2">
          <Textarea id="tpl-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
        </Field>
      </div>

      {templates.length === 0 ? (
        <p className="text-sm text-muted-foreground">No templates yet for this organisation.</p>
      ) : (
        <ul className="space-y-2">
          {templates.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
              <div>
                <p className="text-sm font-medium">{t.name}</p>
                <p className="text-xs text-muted-foreground">
                  {t.slotCount} slot{t.slotCount === 1 ? "" : "s"}
                  {t.sourceWeekMonday ? ` · from ${t.sourceWeekMonday}` : ""}
                  {t.description ? ` · ${t.description}` : ""}
                </p>
              </div>
              <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => openPreview(t.id)}>
                Preview & apply
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent title="Apply template as drafts" description={`Week starting ${weekMonday}. Conflicts with published shifts are skipped.`}>
          {preview ? (
            <div className="space-y-3 text-sm">
              <p>
                <span className="font-medium">{preview.creatable}</span> draft
                {preview.creatable === 1 ? "" : "s"} will be created
                {preview.skipped ? (
                  <>
                    {" "}
                    · <span className="font-medium text-danger-fg">{preview.skipped}</span> skipped (published conflicts)
                  </>
                ) : null}
              </p>
              {preview.conflicts.length > 0 ? (
                <ul className="max-h-28 space-y-1 overflow-y-auto text-xs text-danger-fg">
                  {preview.conflicts.map((c) => (
                    <li key={`${c.existingShiftId}-${c.slotIndex}`}>Slot {c.slotIndex + 1}: {c.reason}</li>
                  ))}
                </ul>
              ) : null}
              {preview.softConflicts.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Note: {preview.softConflicts.length} overlap with existing drafts (still created).
                </p>
              ) : null}
              {preview.planned.length > 0 ? (
                <ul className="max-h-36 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                  {preview.planned.slice(0, 12).map((p, i) => (
                    <li key={`${p.startsAt}-${i}`}>
                      {p.roleTitle} · {p.workplaceLabel} · {p.startsAt.slice(0, 16).replace("T", " ")}
                    </li>
                  ))}
                  {preview.planned.length > 12 ? <li>…and {preview.planned.length - 12} more</li> : null}
                </ul>
              ) : null}
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => setPreviewOpen(false)}>
                  Cancel
                </Button>
                <Button type="button" disabled={pending || preview.creatable === 0} onClick={applyPreview}>
                  Apply as drafts
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

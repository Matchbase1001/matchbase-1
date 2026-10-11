"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, GitBranch, Plus, Save, Trash2 } from "lucide-react";
import { WEEKDAYS, type ApplicationQuestion, type QuestionType, type Weekday } from "@/lib/domain/types";
import { DAY_LABELS } from "@/lib/domain/time";
import { updateQuestions } from "@/server/actions/jobs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Switch } from "@/components/ui/primitives";

const TYPE_LABELS: Record<QuestionType, string> = {
  short_text: "Short text",
  long_text: "Paragraph",
  single_choice: "Single choice",
  multi_choice: "Multiple choice",
  yes_no: "Yes / no",
  number: "Number",
  date: "Date",
  time_range: "Time range",
  availability_grid: "Weekly availability",
  file: "File upload",
};

export function FormBuilder({ jobId, initial, canEdit }: { jobId: string; initial: ApplicationQuestion[]; canEdit: boolean }) {
  const [qs, setQs] = useState(() => [...initial].sort((a, b) => a.order - b.order));
  const [pending, start] = useTransition();
  const router = useRouter();
  const dirty = JSON.stringify(qs) !== JSON.stringify([...initial].sort((a, b) => a.order - b.order));
  const update = (id: string, patch: Partial<ApplicationQuestion>) => setQs(qs.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...qs];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    setQs(next.map((q, k) => ({ ...q, order: k })));
  };

  return (
    <div className="space-y-3">
      {qs.map((q, i) => {
        const parents = qs.filter((p) => p.id !== q.id && (p.type === "yes_no" || p.type === "single_choice"));
        const parent = q.showIf ? qs.find((p) => p.id === q.showIf!.questionId) : undefined;
        return (
          <div key={q.id} className="rounded-xl border border-border bg-surface p-4">
            <div className="flex items-start gap-3">
              <span className="mt-1.5 text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="outline">{TYPE_LABELS[q.type]}</Badge>
                  {q.attribute ? <Badge tone="intelligence">Feeds matching</Badge> : null}
                  {q.showIf ? (
                    <Badge tone="primary">
                      <GitBranch aria-hidden /> Shown when “{parent?.label ?? "?"}” = {String(q.showIf.equals)}
                    </Badge>
                  ) : null}
                </div>
                <div className="grid gap-3 md:grid-cols-[1fr_180px]">
                  <Field label="Question" htmlFor={`${q.id}-label`}>
                    <Input id={`${q.id}-label`} value={q.label} disabled={!canEdit} onChange={(e) => update(q.id, { label: e.target.value })} />
                  </Field>
                  <Field label="Answer type" htmlFor={`${q.id}-type`}>
                    <Select id={`${q.id}-type`} value={q.type} disabled={!canEdit || !!q.attribute} onChange={(e) => update(q.id, { type: e.target.value as QuestionType })}>
                      {Object.entries(TYPE_LABELS).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                {q.type === "single_choice" || q.type === "multi_choice" ? (
                  <Field label="Options" htmlFor={`${q.id}-opts`} hint="Separate with commas">
                    <Input
                      id={`${q.id}-opts`}
                      defaultValue={(q.options ?? []).join(", ")}
                      disabled={!canEdit}
                      onBlur={(e) =>
                        update(q.id, {
                          options: e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </Field>
                ) : null}
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
                  <label className="flex items-center gap-2">
                    <Switch checked={q.required} disabled={!canEdit} onCheckedChange={(v) => update(q.id, { required: v })} /> Required
                  </label>
                  <label className="flex items-center gap-2">
                    <span>Show only if</span>
                    <Select
                      aria-label="Condition question"
                      className="h-8 w-56"
                      disabled={!canEdit}
                      value={q.showIf?.questionId ?? ""}
                      onChange={(e) => update(q.id, { showIf: e.target.value ? { questionId: e.target.value, equals: true } : undefined })}
                    >
                      <option value="">Always shown</option>
                      {parents.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label.slice(0, 50)}
                        </option>
                      ))}
                    </Select>
                    {q.showIf && parent ? (
                      <Select
                        aria-label="Condition answer"
                        className="h-8 w-32"
                        disabled={!canEdit}
                        value={String(q.showIf.equals)}
                        onChange={(e) => update(q.id, { showIf: { questionId: q.showIf!.questionId, equals: parent.type === "yes_no" ? e.target.value === "true" : e.target.value } })}
                      >
                        {parent.type === "yes_no" ? (
                          <>
                            <option value="true">is Yes</option>
                            <option value="false">is No</option>
                          </>
                        ) : (
                          (parent.options ?? []).map((o) => (
                            <option key={o} value={o}>
                              is {o}
                            </option>
                          ))
                        )}
                      </Select>
                    ) : null}
                  </label>
                  {!q.attribute && (q.type === "yes_no" || q.type === "time_range") ? (
                    <label className="flex items-center gap-2">
                      <span>Updates availability for</span>
                      <Select
                        aria-label="Availability day"
                        className="h-8 w-36"
                        disabled={!canEdit}
                        value={q.day ?? ""}
                        onChange={(e) => update(q.id, { day: (e.target.value || undefined) as Weekday | undefined })}
                      >
                        <option value="">No specific day</option>
                        {WEEKDAYS.map((d) => (
                          <option key={d} value={d}>
                            {DAY_LABELS[d].long}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ) : null}
                </div>
              </div>
              {canEdit ? (
                <div className="flex flex-col gap-1">
                  <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Move down" disabled={i === qs.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove question ${i + 1}`} onClick={() => setQs(qs.filter((x) => x.id !== q.id && x.showIf?.questionId !== q.id))}>
                    <Trash2 />
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => setQs([...qs, { id: `${jobId}-q${Math.random().toString(36).slice(2, 8)}`, label: "New question", type: "short_text", required: false, order: qs.length }])}
          >
            <Plus /> Add question
          </Button>
          <Button
            disabled={!dirty || pending}
            onClick={() =>
              start(async () => {
                const res = await updateQuestions(jobId, qs);
                if (res.ok) {
                  toast.success("Application form saved");
                  router.refresh();
                } else toast.error(res.error);
              })
            }
          >
            <Save /> {pending ? "Saving…" : "Save form"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

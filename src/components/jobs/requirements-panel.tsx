"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, FlaskConical, RotateCcw, Save, Sparkles } from "lucide-react";
import type { Requirement } from "@/lib/domain/types";
import { updateRequirements } from "@/server/actions/jobs";
import { previewScenario, type PreviewResult } from "@/server/actions/scenarios";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RequirementsEditor, type RequirementIssueLike } from "./requirements-editor";
import type { JobContext } from "./requirement-templates";
import { cn } from "@/lib/utils";

type Counts = { meets: number; insufficient_info: number; needs_review: number; does_not_meet: number };

export function RequirementsPanel({ jobId, initial, version, ctx, canEdit, counts }: { jobId: string; initial: Requirement[]; version: number; ctx: JobContext; canEdit: boolean; counts: Counts }) {
  const router = useRouter();
  const [reqs, setReqs] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const [issues, setIssues] = useState<RequirementIssueLike[]>([]);
  const [preview, setPreview] = useState<Extract<PreviewResult, { ok: true }>["data"] | null>(null);
  const [lastSave, setLastSave] = useState<{ version: number; before: Counts; after: Counts } | null>(null);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(reqs) !== JSON.stringify(baseline);

  const onChange = (next: Requirement[]) => {
    setReqs(next);
    setPreview(null);
  };

  const runPreview = () =>
    start(async () => {
      const res = await previewScenario(jobId, reqs);
      if (!res.ok) {
        setIssues(res.issues ?? []);
        toast.error(res.error);
        return;
      }
      setIssues([]);
      setPreview(res.data!);
    });

  const save = () =>
    start(async () => {
      const res = await updateRequirements(jobId, reqs);
      if (!res.ok) {
        setIssues(res.issues ?? []);
        toast.error(res.error);
        return;
      }
      setIssues([]);
      setPreview(null);
      setBaseline(reqs);
      setLastSave({ version: res.data!.version, before: res.data!.previous, after: res.data!.counts });
      toast.success(`Requirements saved (version ${res.data!.version}). All applications were re-evaluated.`);
      router.refresh();
    });

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
      <div>
        <RequirementsEditor value={reqs} onChange={onChange} ctx={ctx} issues={issues} disabled={!canEdit || pending} />
      </div>
      <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-intelligence" aria-hidden /> Live matching
            </CardTitle>
            <CardDescription>Requirements version {lastSave?.version ?? version}. Saving re-evaluates every application.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <OutcomeGrid counts={lastSave?.after ?? counts} before={lastSave?.before} />
            {canEdit ? (
              <div className="flex flex-col gap-2">
                <Button onClick={save} disabled={!dirty || pending}>
                  <Save /> {pending ? "Working…" : "Save & recalculate"}
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="intelligence" onClick={runPreview} disabled={!dirty || pending}>
                    <FlaskConical /> Preview impact
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setReqs(baseline);
                      setPreview(null);
                      setIssues([]);
                    }}
                    disabled={!dirty || pending}
                  >
                    <RotateCcw /> Discard
                  </Button>
                </div>
                {dirty ? <p className="text-xs text-warning-fg">You have unsaved changes. Preview first to see the effect without changing the live job.</p> : null}
              </div>
            ) : (
              <p className="text-[13px] text-muted-foreground">You can view requirements but not change them.</p>
            )}
          </CardContent>
        </Card>
        {preview ? (
          <Card className="border-intelligence/40">
            <CardHeader>
              <CardTitle>Impact preview</CardTitle>
              <CardDescription>
                {preview.before.total.toLocaleString("en")} active applicants re-evaluated in {preview.durationMs} ms. Nothing has been saved.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Delta label="Meet essentials" a={preview.before.counts.meets} b={preview.after.counts.meets} />
              <Delta label="Missing information" a={preview.before.counts.insufficient_info} b={preview.after.counts.insufficient_info} invert />
              <Delta label="Strong preference match" a={preview.before.strongPreferred} b={preview.after.strongPreferred} />
              {preview.tradeoffs.length ? (
                <ul className="list-disc space-y-1 pl-4 text-[13px] text-muted-foreground">
                  {preview.tradeoffs.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function OutcomeGrid({ counts, before }: { counts: Counts; before?: Counts }) {
  const items = [
    { k: "meets" as const, label: "Meet essentials", cls: "text-positive-fg" },
    { k: "insufficient_info" as const, label: "Missing info", cls: "text-warning-fg" },
    { k: "needs_review" as const, label: "Needs review", cls: "text-primary" },
    { k: "does_not_meet" as const, label: "Not met", cls: "text-danger-fg" },
  ];
  return (
    <dl className="grid grid-cols-2 gap-2" aria-live="polite">
      {items.map((i) => {
        const diff = before ? counts[i.k] - before[i.k] : 0;
        return (
          <div key={i.k} className="rounded-lg bg-surface-subtle p-2.5">
            <dt className="text-xs text-muted-foreground">{i.label}</dt>
            <dd className={cn("text-lg font-semibold tabular-nums", i.cls)}>
              {counts[i.k].toLocaleString("en")}
              {diff ? <span className="ml-1.5 text-xs font-medium text-muted-foreground">{diff > 0 ? `+${diff}` : diff}</span> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Delta({ label, a, b, invert }: { label: string; a: number; b: number; invert?: boolean }) {
  const d = b - a;
  const good = invert ? d < 0 : d > 0;
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1.5 tabular-nums">
        {a.toLocaleString("en")} <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden /> <span className="font-semibold">{b.toLocaleString("en")}</span>
        {d ? (
          <span className={cn("text-xs font-medium", good ? "text-positive-fg" : "text-danger-fg")}>
            ({d > 0 ? "+" : ""}
            {d})
          </span>
        ) : null}
      </span>
    </div>
  );
}

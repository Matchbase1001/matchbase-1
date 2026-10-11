"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, Check, FlaskConical, Info, RotateCcw, Save, Trash2, Wand2 } from "lucide-react";
import type { Requirement } from "@/lib/domain/types";
import { suggestLevers } from "@/lib/simulator/levers";
import { applyScenario, deleteScenario, previewScenario, saveScenario, type PreviewResult } from "@/server/actions/scenarios";
import { RequirementsEditor, type RequirementIssueLike } from "@/components/jobs/requirements-editor";
import type { JobContext } from "@/components/jobs/requirement-templates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/form-controls";
import { ConfirmDialog } from "@/components/ui/overlay";
import { cn, relativeTime } from "@/lib/utils";

type Preview = Extract<PreviewResult, { ok: true }>["data"] & {};

export interface SavedScenarioView {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
  appliedAt?: string;
  baseRequirementsVersion: number;
}

export function SimulatorWorkbench({
  jobId,
  jobTitle,
  current,
  version,
  initial,
  ctx,
  scenarios,
  activeScenarioId,
  canApply,
}: {
  jobId: string;
  jobTitle: string;
  current: Requirement[];
  version: number;
  initial: Requirement[];
  ctx: JobContext;
  scenarios: SavedScenarioView[];
  activeScenarioId?: string;
  canApply: boolean;
}) {
  const router = useRouter();
  const [reqs, setReqs] = useState(initial);
  const [issues, setIssues] = useState<RequirementIssueLike[]>([]);
  const [result, setResult] = useState<Preview | null>(null);
  const [applied, setApplied] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const levers = useMemo(() => suggestLevers(current), [current]);
  const changed = JSON.stringify(reqs) !== JSON.stringify(current);
  const active = scenarios.find((s) => s.id === activeScenarioId);

  const simulate = (next: Requirement[] = reqs) =>
    start(async () => {
      const res = await previewScenario(jobId, next, { requireFeature: true });
      if (!res.ok) {
        setIssues(res.issues ?? []);
        toast.error(res.error);
        return;
      }
      setIssues([]);
      setResult(res.data!);
    });

  const pull = (lever: (typeof levers)[number]) => {
    const next = lever.apply(reqs);
    setReqs(next);
    setApplied((a) => [...a, lever.key]);
    simulate(next);
  };

  const reset = () => {
    setReqs(current);
    setApplied([]);
    setResult(null);
    setIssues([]);
  };

  const save = () =>
    start(async () => {
      const res = await saveScenario(jobId, name, reqs);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Scenario saved. The live job is unchanged.");
      setName("");
      router.replace(`/employer/simulator?job=${jobId}&scenario=${res.data!.id}`, { scroll: false });
    });

  const apply = (id: string) =>
    start(async () => {
      const res = await applyScenario(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Scenario applied. Requirements updated and every application re-evaluated.");
      router.replace(`/employer/simulator?job=${jobId}`, { scroll: false });
      router.refresh();
    });

  const remove = (id: string) =>
    start(async () => {
      const res = await deleteScenario(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Scenario deleted");
      router.replace(`/employer/simulator?job=${jobId}`, { scroll: false });
    });

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0 space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Wand2 className="size-4 text-intelligence" aria-hidden /> Quick what-ifs
            </CardTitle>
            <CardDescription>Each adjustment runs a simulation against the current applicants of {jobTitle}. They stack until you reset.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {levers.length === 0 ? <p className="text-sm text-muted-foreground">No quick adjustments for these requirements. Edit them below.</p> : null}
            {levers.map((l) => {
              const used = applied.includes(l.key);
              return (
                <button
                  key={l.key}
                  type="button"
                  disabled={pending || used}
                  onClick={() => pull(l)}
                  title={l.description}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-left text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-default",
                    used ? "border-intelligence/40 bg-intelligence-soft text-intelligence-text" : "border-border bg-surface hover:border-intelligence/50 hover:text-intelligence-text",
                  )}
                >
                  {used ? <Check className="size-3.5" aria-hidden /> : null}
                  {l.label}
                </button>
              );
            })}
          </CardContent>
        </Card>

        <div>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">Scenario requirements</h2>
              <p className="text-[13px] text-muted-foreground">{active ? `Loaded “${active.name}”.` : "Starting from the live requirements."} Changes here never touch the published job.</p>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={reset} disabled={pending || !changed}>
                <RotateCcw /> Reset to live
              </Button>
              <Button variant="intelligence" size="sm" onClick={() => simulate()} disabled={pending}>
                <FlaskConical /> {pending ? "Simulating…" : "Run simulation"}
              </Button>
            </div>
          </div>
          <RequirementsEditor
            value={reqs}
            onChange={(next) => {
              setReqs(next);
              setResult(null);
            }}
            ctx={ctx}
            issues={issues}
            disabled={pending}
          />
        </div>
      </div>

      <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <Results result={result} pending={pending} changed={changed} />

        <Card>
          <CardHeader>
            <CardTitle>Save this scenario</CardTitle>
            <CardDescription>Saved scenarios can be compared later. Applying one to the live job is a separate step.</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
            >
              <label htmlFor="scenario-name" className="sr-only">
                Scenario name
              </label>
              <Input id="scenario-name" placeholder="e.g. Relax Saturday finish" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
              <Button type="submit" variant="secondary" disabled={pending || name.trim().length < 2 || !changed}>
                <Save /> Save
              </Button>
            </form>
            {!changed ? <p className="mt-2 text-xs text-muted-foreground">Make a change first.</p> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Saved scenarios</CardTitle>
            <CardDescription>For this job. Live requirements are version {version}.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            {scenarios.length === 0 ? <p className="px-5 pb-3 text-sm text-muted-foreground">None yet.</p> : null}
            <ul className="divide-y divide-border">
              {scenarios.map((s) => (
                <li key={s.id} className={cn("px-5 py-3", s.id === activeScenarioId && "bg-intelligence-soft/40")}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={`/employer/simulator?job=${jobId}&scenario=${s.id}`} scroll={false} className="text-sm font-medium hover:text-primary hover:underline">
                        {s.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {s.createdBy} · {relativeTime(s.createdAt)}
                        {s.baseRequirementsVersion !== version ? ` · based on v${s.baseRequirementsVersion}` : ""}
                      </p>
                    </div>
                    {s.appliedAt ? <Badge tone="positive">Applied {relativeTime(s.appliedAt)}</Badge> : null}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {canApply && !s.appliedAt ? (
                      <ConfirmDialog
                        trigger={
                          <Button size="xs" variant="secondary" disabled={pending}>
                            Apply to live job
                          </Button>
                        }
                        title={`Apply “${s.name}” to ${jobTitle}?`}
                        description="This replaces the published requirements, creates a new requirements version and re-evaluates every application. Candidates already contacted are not notified automatically."
                        confirmLabel="Apply scenario"
                        onConfirm={() => apply(s.id)}
                      />
                    ) : null}
                    <ConfirmDialog
                      trigger={
                        <Button size="xs" variant="ghost" disabled={pending} aria-label={`Delete ${s.name}`}>
                          <Trash2 /> Delete
                        </Button>
                      }
                      title="Delete this scenario?"
                      description="The live job is not affected."
                      confirmLabel="Delete"
                      destructive
                      onConfirm={() => remove(s.id)}
                    />
                  </div>
                </li>
              ))}
            </ul>
            {!canApply ? <p className="px-5 pt-2 text-xs text-muted-foreground">Applying a scenario to a live job requires an owner or administrator.</p> : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Results({ result, pending, changed }: { result: Preview | null; pending: boolean; changed: boolean }) {
  if (!result) {
    return (
      <Card className="border-dashed">
        <CardContent className="flex items-start gap-3 py-6 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            {pending
              ? "Running the simulation…"
              : changed
                ? "Run the simulation to see how these requirements change your applicant pool."
                : "Pick a quick what-if or edit the requirements, then run the simulation."}
          </p>
        </CardContent>
      </Card>
    );
  }
  const rows = [
    { label: "Meet essentials", a: result.before.counts.meets, b: result.after.counts.meets },
    { label: "Strong preference match", a: result.before.strongPreferred, b: result.after.strongPreferred },
    { label: "Missing information", a: result.before.counts.insufficient_info, b: result.after.counts.insufficient_info, invert: true },
    { label: "Needs review", a: result.before.counts.needs_review, b: result.after.counts.needs_review, neutral: true },
    { label: "Do not meet", a: result.before.counts.does_not_meet, b: result.after.counts.does_not_meet, invert: true },
  ];
  const blockers = result.pressureAfter.filter((p) => p.soleBlocker > 0 || p.notMet > 0).slice(0, 4);
  return (
    <Card className="border-intelligence/40" aria-live="polite">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FlaskConical className="size-4 text-intelligence" aria-hidden /> Simulation result
        </CardTitle>
        <CardDescription>
          {result.before.total.toLocaleString("en")} active applicants, re-evaluated in {result.durationMs} ms. Based on what applicants have told you; it doesn&apos;t predict who will accept an
          offer.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <dl className="space-y-2">
          {rows.map((r) => {
            const d = r.b - r.a;
            const good = r.neutral ? null : r.invert ? d < 0 : d > 0;
            return (
              <div key={r.label} className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">{r.label}</dt>
                <dd className="flex items-center gap-1.5 tabular-nums">
                  {r.a.toLocaleString("en")} <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden /> <span className="font-semibold">{r.b.toLocaleString("en")}</span>
                  {d ? (
                    <span className={cn("text-xs font-medium", good === null ? "text-muted-foreground" : good ? "text-positive-fg" : "text-danger-fg")}>
                      ({d > 0 ? "+" : ""}
                      {d})
                    </span>
                  ) : null}
                </dd>
              </div>
            );
          })}
        </dl>

        {result.tradeoffs.length ? (
          <div>
            <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Trade-offs</h3>
            <ul className="list-disc space-y-1 pl-4 text-[13px]">
              {result.tradeoffs.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {blockers.length ? (
          <div>
            <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Remaining essential blockers</h3>
            <ul className="space-y-1 text-[13px]">
              {blockers.map((p) => (
                <li key={p.requirementId} className="flex justify-between gap-2">
                  <span className="min-w-0 truncate">{p.label}</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {p.notMet} not met{p.soleBlocker ? ` · only blocker for ${p.soleBlocker}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <PeopleList title="Would newly meet essentials" total={result.newlyMeetingTotal} people={result.newlyMeeting} />
        <PeopleList title="Would no longer meet essentials" total={result.noLongerMeetingTotal} people={result.noLongerMeeting} />
      </CardContent>
    </Card>
  );
}

function PeopleList({ title, total, people }: { title: string; total: number; people: { applicationId: string; name: string; reason: string }[] }) {
  if (total === 0) return null;
  return (
    <div>
      <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {title} ({total.toLocaleString("en")})
      </h3>
      <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
        {people.map((p) => (
          <li key={p.applicationId} className="text-[13px]">
            <Link href={`/employer/candidates/${p.applicationId}`} className="font-medium hover:text-primary hover:underline">
              {p.name}
            </Link>
            <span className="block text-xs text-muted-foreground">{p.reason}</span>
          </li>
        ))}
      </ul>
      {total > people.length ? (
        <p className="mt-1 text-xs text-muted-foreground">
          Showing {people.length} of {total.toLocaleString("en")}.
        </p>
      ) : null}
    </div>
  );
}

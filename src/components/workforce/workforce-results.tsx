"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CircleCheck, CircleDashed, HelpCircle, Save, Scale, Users } from "lucide-react";
import type { EssentialOutcome } from "@/lib/domain/types";
import type { PlanStatus, WorkforcePlanResult } from "@/lib/workforce/optimise";
import { DAY_LABELS, formatMinutes } from "@/lib/domain/time";
import { saveWorkforceScenario } from "@/server/actions/workforce";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/form-controls";
import { Progress } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export interface MemberView {
  id: string;
  name: string;
  hourlyRate: number;
  rateSource: "expectation" | "plan_default";
  essential: EssentialOutcome;
}

const STATUS: Record<PlanStatus, { label: string; tone: "positive" | "warning" | "danger"; text: string }> = {
  fully_covered: { label: "All shifts covered", tone: "positive", text: "Every required shift seat is covered within the weekly budget, based on stated availability." },
  partial_coverage: { label: "Partial coverage", tone: "warning", text: "Some shift seats can't be covered by this group. See the gaps below." },
  over_budget: { label: "Over budget", tone: "danger", text: "All seats are covered, but the estimated weekly cost exceeds the budget." },
  partial_and_over_budget: { label: "Partial and over budget", tone: "danger", text: "Some seats are uncovered and the estimated cost exceeds the budget." },
};

export function WorkforceResults({
  planId,
  options,
  members,
  currency,
  weeklyBudget,
  canSave,
}: {
  planId: string;
  options: WorkforcePlanResult[];
  members: MemberView[];
  currency: string;
  weeklyBudget: number;
  canSave: boolean;
}) {
  const [selected, setSelected] = useState(0);
  const money = (n: number) => new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  const byId = new Map(members.map((m) => [m.id, m]));
  const option = options[selected];

  return (
    <div className="space-y-6">
      <div role="radiogroup" aria-label="Staffing options" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        {options.map((o, i) => {
          const s = STATUS[o.status];
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={selected === i}
              onClick={() => setSelected(i)}
              className={cn(
                "flex flex-col gap-2 rounded-xl border bg-surface p-4 text-left shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                selected === i ? "border-intelligence ring-1 ring-intelligence" : "border-border hover:border-border-strong",
              )}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="text-sm font-semibold">{o.label}</span>
                {i === 0 ? <Badge tone="intelligence">Recommended</Badge> : null}
              </span>
              <Badge tone={s.tone} className="self-start">
                {s.label}
              </Badge>
              <dl className="grid grid-cols-3 gap-1 text-xs">
                <div>
                  <dt className="text-muted-foreground">Coverage</dt>
                  <dd className="text-sm font-semibold tabular-nums">{o.coveragePct}%</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Weekly</dt>
                  <dd className={cn("text-sm font-semibold tabular-nums", o.weeklyCost > weeklyBudget && "text-danger-fg")}>{money(o.weeklyCost)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Hires</dt>
                  <dd className="text-sm font-semibold tabular-nums">{o.candidateIds.length}</dd>
                </div>
              </dl>
            </button>
          );
        })}
      </div>

      {option ? <OptionDetail key={option.id} planId={planId} option={option} byId={byId} money={money} weeklyBudget={weeklyBudget} canSave={canSave} /> : null}
    </div>
  );
}

function OptionDetail({
  planId,
  option,
  byId,
  money,
  weeklyBudget,
  canSave,
}: {
  planId: string;
  option: WorkforcePlanResult;
  byId: Map<string, MemberView>;
  money: (n: number) => string;
  weeklyBudget: number;
  canSave: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(option.label);
  const [pending, start] = useTransition();
  const s = STATUS[option.status];
  const name_ = (id: string) => byId.get(id)?.name ?? "Applicant";
  const assumedRates = option.candidateIds.filter((id) => byId.get(id)?.rateSource === "plan_default").length;
  const unconfirmed = option.candidateIds.filter((id) => byId.get(id)?.essential !== "meets").length;

  const save = () =>
    start(async () => {
      const objective = option.objective === "fewer_hires" ? "max_coverage" : option.objective;
      const res = await saveWorkforceScenario(planId, name, option.candidateIds, objective);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Option saved for comparison. No one has been contacted.");
      router.refresh();
    });

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-6">
        <div
          className={cn(
            "flex items-start gap-3 rounded-xl border p-4",
            s.tone === "positive" ? "border-positive-fg/30 bg-positive-bg/50" : s.tone === "warning" ? "border-warning-fg/30 bg-warning-bg/50" : "border-danger-fg/30 bg-danger-bg/50",
          )}
        >
          {s.tone === "positive" ? (
            <CircleCheck className="mt-0.5 size-5 shrink-0 text-positive-fg" aria-hidden />
          ) : (
            <AlertTriangle className={cn("mt-0.5 size-5 shrink-0", s.tone === "warning" ? "text-warning-fg" : "text-danger-fg")} aria-hidden />
          )}
          <div className="text-sm">
            <p className="font-semibold">
              {option.label}: {s.label.toLowerCase()}
            </p>
            <p className="text-muted-foreground">{s.text} This is a planning estimate, not a compliance check.</p>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Shift coverage</CardTitle>
            <CardDescription>
              {option.seatsFilled} of {option.seatsRequired} shift seats filled ({option.coveragePct}%).
            </CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            <Table>
              <THead>
                <TR>
                  <TH className="pl-5">Shift</TH>
                  <TH>Covered by</TH>
                  <TH className="pr-5 text-right">Seats</TH>
                </TR>
              </THead>
              <TBody>
                {option.coverage.map((c) => {
                  const missing = c.required - c.assigned.length;
                  return (
                    <TR key={c.shiftId}>
                      <TD className="pl-5 align-top">
                        <p className="text-sm font-medium">{c.label}</p>
                        <p className="text-xs text-muted-foreground">
                          {DAY_LABELS[c.day].short} {formatMinutes(c.start)}–{formatMinutes(c.end)}
                        </p>
                      </TD>
                      <TD className="align-top">
                        <div className="flex flex-wrap gap-1">
                          {c.assigned.map((id) => (
                            <Link key={id} href={`/employer/candidates/${id}`} className="rounded-md bg-intelligence-soft px-1.5 py-0.5 text-xs font-medium text-intelligence-text hover:underline">
                              {name_(id)}
                            </Link>
                          ))}
                          {missing > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-danger-bg px-1.5 py-0.5 text-xs font-medium text-danger-fg">
                              <CircleDashed className="size-3" aria-hidden /> {missing} uncovered
                            </span>
                          ) : null}
                        </div>
                        {c.pendingConfirmation.length > 0 && missing > 0 ? (
                          <p className="mt-1.5 text-xs text-muted-foreground">
                            <HelpCircle className="mr-1 inline size-3 align-[-2px] text-warning-fg" aria-hidden />
                            Could be covered if they confirm availability:{" "}
                            {c.pendingConfirmation.slice(0, 4).map((id, i) => (
                              <span key={id}>
                                {i > 0 ? ", " : ""}
                                <Link href={`/employer/candidates/${id}`} className="text-primary hover:underline">
                                  {name_(id)}
                                </Link>
                              </span>
                            ))}
                            {c.pendingConfirmation.length > 4 ? ` and ${c.pendingConfirmation.length - 4} more` : ""}
                          </p>
                        ) : null}
                      </TD>
                      <TD className={cn("pr-5 text-right align-top tabular-nums", missing > 0 ? "text-danger-fg" : "text-positive-fg")}>
                        {c.assigned.length}/{c.required}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="size-4 text-muted-foreground" aria-hidden /> Proposed team
            </CardTitle>
            <CardDescription>Hours and cost are estimates from stated availability and pay expectations.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            <Table>
              <THead>
                <TR>
                  <TH className="pl-5">Candidate</TH>
                  <TH>Hours / week</TH>
                  <TH>Shifts</TH>
                  <TH className="pr-5 text-right">Est. weekly cost</TH>
                </TR>
              </THead>
              <TBody>
                {option.loads.map((l) => {
                  const m = byId.get(l.candidateId);
                  return (
                    <TR key={l.candidateId}>
                      <TD className="pl-5">
                        <Link href={`/employer/candidates/${l.candidateId}`} className="text-sm font-medium hover:text-primary hover:underline">
                          {l.name}
                        </Link>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {m?.rateSource === "plan_default" ? <Badge tone="warning">Rate assumed</Badge> : <Badge tone="outline">{money(m?.hourlyRate ?? 0)}/hr expected</Badge>}
                          {m && m.essential !== "meets" ? <Badge tone="warning">Essentials not confirmed</Badge> : null}
                        </div>
                      </TD>
                      <TD className="min-w-32">
                        <span className="text-sm tabular-nums">
                          {l.hours} / {l.maxWeeklyHours}h
                        </span>
                        <Progress value={(l.hours / Math.max(1, l.maxWeeklyHours)) * 100} tone="intelligence" className="mt-1 h-1.5" label={`${l.name} hours`} />
                      </TD>
                      <TD className="tabular-nums">{l.shifts}</TD>
                      <TD className="pr-5 text-right tabular-nums">{money(l.cost)}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Scale className="size-4 text-intelligence" aria-hidden /> Cost and trade-offs
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Estimated weekly cost</span>
                <span className="font-semibold tabular-nums">{money(option.weeklyCost)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Budget</span>
                <span className="tabular-nums">{money(weeklyBudget)}</span>
              </div>
              <Progress
                value={Math.min(100, (option.weeklyCost / Math.max(1, weeklyBudget)) * 100)}
                tone={option.weeklyCost > weeklyBudget ? "danger" : "intelligence"}
                className="mt-2"
                label="Budget used"
              />
            </div>
            <ul className="list-disc space-y-1 pl-4 text-[13px]">
              {option.tradeoffs.map((t) => (
                <li key={t}>{t}</li>
              ))}
              {assumedRates ? <li>{assumedRates} hire(s) haven&apos;t stated a pay expectation; the plan&apos;s default rate is used.</li> : null}
              {unconfirmed ? <li>{unconfirmed} hire(s) haven&apos;t confirmed every essential requirement yet.</li> : null}
            </ul>
            {option.conflicts.length ? (
              <div>
                <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Things to check</h3>
                <ul className="list-disc space-y-1 pl-4 text-[13px] text-muted-foreground">
                  {option.conflicts.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="rounded-lg border border-warning-fg/30 bg-warning-bg/50 p-3 text-xs text-warning-fg">{option.complianceNote}</p>
          </CardContent>
        </Card>

        {canSave ? (
          <Card>
            <CardHeader>
              <CardTitle>Save this option</CardTitle>
              <CardDescription>Keeps the group for comparison. It doesn&apos;t contact or move anyone.</CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  save();
                }}
              >
                <label htmlFor="ws-name" className="sr-only">
                  Option name
                </label>
                <Input id="ws-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
                <Button type="submit" variant="secondary" disabled={pending || name.trim().length < 2}>
                  <Save /> Save
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

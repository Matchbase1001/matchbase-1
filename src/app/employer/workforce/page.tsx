import type { Metadata } from "next";
import Link from "next/link";
import { Puzzle } from "lucide-react";
import { PlanEditor } from "@/components/workforce/plan-editor";
import { CreatePlanButton, DeleteOptionButton } from "@/components/workforce/workforce-actions";
import { WorkforceResults } from "@/components/workforce/workforce-results";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, NoAccess, PageHeader, UpgradePrompt } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/url-filters";
import { hasFeature } from "@/lib/billing/plans";
import { DAY_LABELS, formatMinutes } from "@/lib/domain/time";
import { validatePlan } from "@/lib/workforce/optimise";
import { relativeTime } from "@/lib/utils";
import { requireEmployer, visibleJobs } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { candidateName, userName } from "@/server/queries/employer";
import { POOL_LABELS, solvePlan, type PoolMode } from "@/server/services/workforce";

export const metadata: Metadata = { title: "Workforce Puzzle" };

export default async function WorkforcePage({ searchParams }: PageProps<"/employer/workforce">) {
  const sp = await searchParams;
  const ctx = await requireEmployer();
  if (!ctx.can("workforce:run")) return <NoAccess description="Your role can't run workforce planning. Ask an administrator if you need access." />;
  const gate = hasFeature(ctx.plan, "workforce_puzzle", db().plans);
  if (!gate.allowed) return <UpgradePrompt feature="The Workforce Puzzle" reason={gate.reason} canManageBilling={ctx.can("billing:manage")} />;

  const state = db();
  const jobs = visibleJobs(ctx).filter((j) => j.status !== "closed");
  const jobIds = new Set(jobs.map((j) => j.id));
  const plans = state.staffingPlans.filter((p) => p.orgId === ctx.org.id && jobIds.has(p.jobId));
  const jobsWithoutPlan = jobs.filter((j) => !plans.some((p) => p.jobId === j.id) && j.status !== "draft");

  const header = (
    <PageHeader
      title="Workforce Puzzle"
      badge={<Badge tone="intelligence">Optimiser</Badge>}
      description="Find a group of applicants that together covers your roster within budget. The optimiser recommends; your team decides who to contact."
    />
  );

  if (plans.length === 0) {
    return (
      <>
        {header}
        <EmptyState
          icon={<Puzzle />}
          title="No staffing plans yet"
          description="A staffing plan lists the shifts you need covered, how many people to hire and your weekly budget."
          action={jobsWithoutPlan[0] ? <CreatePlanButton jobId={jobsWithoutPlan[0].id} label={`Create a plan for ${jobsWithoutPlan[0].title}`} /> : undefined}
        />
      </>
    );
  }

  const plan = plans.find((p) => p.id === sp.plan) ?? plans[0];
  const job = jobs.find((j) => j.id === plan.jobId)!;
  const mode: PoolMode = sp.pool === "shortlisted" || sp.pool === "viable" ? sp.pool : "meets";
  const errors = validatePlan(plan);
  const out = errors.length ? null : solvePlan(job, plan, mode);
  const saved = state.workforceScenarios.filter((s) => s.planId === plan.id && s.orgId === ctx.org.id);
  const seats = plan.shifts.reduce((s, x) => s + x.required, 0);
  const money = (n: number) => new Intl.NumberFormat("en", { style: "currency", currency: plan.currency, maximumFractionDigits: 0 }).format(n);

  return (
    <>
      {header}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <UrlSelect param="plan" value={plan.id} label="Staffing plan" resetParams={["pool"]} className="w-full max-w-sm" options={plans.map((p) => ({ value: p.id, label: p.name }))} />
        <UrlSelect
          param="pool"
          value={mode}
          label="Candidate pool"
          className="w-full max-w-xs"
          options={(Object.keys(POOL_LABELS) as PoolMode[]).map((k) => ({ value: k, label: `Pool: ${POOL_LABELS[k].label}` }))}
        />
        <PlanEditor
          key={plan.updatedAt}
          planId={plan.id}
          initial={{
            name: plan.name,
            shifts: plan.shifts,
            hiresTarget: plan.hiresTarget,
            weeklyBudget: plan.weeklyBudget,
            defaultHourlyRate: plan.defaultHourlyRate,
            maxHoursPerWeek: plan.maxHoursPerWeek,
            minRestHours: plan.minRestHours,
            currency: plan.currency,
          }}
        />
        {jobsWithoutPlan.length ? <CreatePlanButton jobId={jobsWithoutPlan[0].id} label={`New plan for ${jobsWithoutPlan[0].title}`} /> : null}
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader>
            <CardTitle>{plan.name}</CardTitle>
            <CardDescription>
              For{" "}
              <Link href={`/employer/jobs/${job.id}`} className="text-primary hover:underline">
                {job.title}
              </Link>{" "}
              · {plan.hiresTarget} hires · {seats} shift seats · budget {money(plan.weeklyBudget)}/week · max {plan.maxHoursPerWeek}h per person · {plan.minRestHours}h rest between shifts
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {plan.shifts.map((s) => {
                const supply = out?.shiftCounts.find((c) => c.shiftId === s.id);
                const short = supply ? supply.available < s.required : false;
                return (
                  <li key={s.id} className="rounded-lg border border-border p-2.5 text-[13px]">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium">{s.label || `${DAY_LABELS[s.day].long} shift`}</span>
                      <Badge tone="outline">×{s.required}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {DAY_LABELS[s.day].short} {formatMinutes(s.start)}–{formatMinutes(s.end)}
                      {s.skills.length ? ` · needs ${s.skills.join(", ")}` : ""}
                    </p>
                    {supply ? (
                      <p className={short ? "mt-1 text-xs text-danger-fg" : "mt-1 text-xs text-muted-foreground"}>
                        {supply.available} in pool available{supply.unknown ? ` · ${supply.unknown} unsure` : ""}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Candidate pool</CardTitle>
            <CardDescription>{POOL_LABELS[mode].hint}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className="text-2xl font-semibold tabular-nums">{out?.poolSize.toLocaleString("en") ?? "—"}</span> <span className="text-muted-foreground">applicants considered</span>
            </p>
            <p className="text-xs text-muted-foreground">
              Candidates who stated they can&apos;t work a shift are never assigned to it. &ldquo;Not sure&rdquo; is treated as unconfirmed, not as unavailable.
            </p>
            {out ? (
              <p className="text-xs text-muted-foreground">
                Solved in {out.durationMs} ms with a transparent heuristic (greedy construction and swap search). Results are good options, not guaranteed optimal.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {errors.length ? (
        <EmptyState icon={<Puzzle />} title="This plan needs attention" description={errors.join(" ")} />
      ) : out && out.alternatives.length ? (
        <WorkforceResults planId={plan.id} options={out.alternatives} members={out.members} currency={plan.currency} weeklyBudget={plan.weeklyBudget} canSave />
      ) : (
        <EmptyState
          icon={<Puzzle />}
          title="No one in this pool can cover these shifts"
          description={mode === "viable" ? "Try changing the shifts, or collect more applications." : "Try including applicants with missing information, or change the shifts."}
        />
      )}

      {saved.length ? (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Saved options</CardTitle>
            <CardDescription>Groups your team saved for comparison. Saving never contacts candidates.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            <ul className="divide-y divide-border">
              {saved.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{s.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {userName(s.createdBy)} · {relativeTime(s.createdAt)} · {s.candidateIds.length} people
                    </p>
                    <p className="mt-1 text-[13px]">
                      {s.candidateIds.map((id, i) => {
                        const app = state.applications.find((a) => a.id === id);
                        return (
                          <span key={id}>
                            {i > 0 ? ", " : ""}
                            <Link href={`/employer/candidates/${id}`} className="hover:text-primary hover:underline">
                              {app ? candidateName(app.candidateId) : "Removed applicant"}
                            </Link>
                          </span>
                        );
                      })}
                    </p>
                  </div>
                  <DeleteOptionButton id={s.id} name={s.name} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}

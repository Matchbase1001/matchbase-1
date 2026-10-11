import type { Metadata } from "next";
import Link from "next/link";
import { FlaskConical, Sparkles } from "lucide-react";
import { StackedOutcomeBar } from "@/components/employer/kpi";
import { JobStatusBadge } from "@/components/jobs/job-status";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requirementPressure } from "@/lib/simulator/simulate";
import { formatNumber, relativeTime } from "@/lib/utils";
import { requireEmployer, visibleJobs } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { getJobMatches, outcomeCounts } from "@/server/services/matching";

export const metadata: Metadata = { title: "Matching" };

const TRIGGER: Record<string, string> = {
  requirements_changed: "Requirements changed",
  manual: "Recalculated",
  clarification_answered: "Clarification answered",
  import: "Import",
  initial: "Initial evaluation",
};

export default async function MatchingPage() {
  const ctx = await requireEmployer("applications:view");
  const state = db();
  const jobs = visibleJobs(ctx)
    .filter((j) => j.status !== "draft")
    .map((job) => {
      const results = [...getJobMatches(job).values()];
      return {
        job,
        counts: outcomeCounts(results),
        total: results.length,
        pressure: requirementPressure(job.requirements, results)
          .filter((p) => p.notMet > 0 || p.unknown > 0)
          .slice(0, 2),
      };
    })
    .sort((a, b) => b.total - a.total);
  const jobIds = new Set(jobs.map((j) => j.job.id));
  const runs = state.matchingRuns.filter((r) => r.orgId === ctx.org.id && jobIds.has(r.jobId)).slice(0, 12);
  const titles = new Map(jobs.map((j) => [j.job.id, j.job.title]));
  const canSimulate = ctx.can("scenarios:run") && ctx.hasFeature("what_if_simulator");

  return (
    <>
      <PageHeader
        title="Matching"
        description="How every application compares with each job's essential and preferred requirements. The rules are deterministic and explainable; your team makes every decision."
      />

      {jobs.length === 0 ? (
        <EmptyState icon={<Sparkles />} title="Nothing to match yet" description="Publish a job and collect applications to see matching results." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {jobs.map(({ job, counts, total, pressure }) => (
            <Card key={job.id}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="truncate">
                      <Link href={`/employer/jobs/${job.id}`} className="hover:text-primary hover:underline">
                        {job.title}
                      </Link>
                    </CardTitle>
                    <CardDescription>
                      {formatNumber(total)} applications · requirements v{job.requirementsVersion}
                    </CardDescription>
                  </div>
                  <JobStatusBadge status={job.status} />
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <StackedOutcomeBar counts={{ meets: counts.meets, insufficient: counts.insufficient_info, needsReview: counts.needs_review, doesNotMeet: counts.does_not_meet }} />
                {pressure.length ? (
                  <ul className="space-y-1 text-[13px]">
                    {pressure.map((p) => (
                      <li key={p.requirementId} className="flex justify-between gap-2">
                        <span className="min-w-0 truncate text-muted-foreground">{p.label}</span>
                        <span className="shrink-0 tabular-nums">
                          {formatNumber(p.notMet)} not met · {formatNumber(p.unknown)} unknown
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="flex flex-wrap gap-3 text-[13px]">
                  <Link href={`/employer/jobs/${job.id}/applications`} className="font-medium text-primary hover:underline">
                    Review applications
                  </Link>
                  <Link href={`/employer/jobs/${job.id}/applications?essential=insufficient_info`} className="text-primary hover:underline">
                    Missing information ({formatNumber(counts.insufficient_info)})
                  </Link>
                  {canSimulate ? (
                    <Link href={`/employer/simulator?job=${job.id}`} className="inline-flex items-center gap-1 text-intelligence-text hover:underline">
                      <FlaskConical className="size-3.5" aria-hidden /> Simulate changes
                    </Link>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Recent matching runs</CardTitle>
          <CardDescription>Every recalculation is recorded with the requirements version it used.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-2">
          {runs.length === 0 ? (
            <p className="px-5 pb-3 text-sm text-muted-foreground">No runs recorded yet.</p>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH className="pl-5">Job</TH>
                  <TH>Trigger</TH>
                  <TH>Version</TH>
                  <TH>Evaluated</TH>
                  <TH>Meet essentials</TH>
                  <TH className="pr-5 text-right">When</TH>
                </TR>
              </THead>
              <TBody>
                {runs.map((r) => (
                  <TR key={r.id}>
                    <TD className="pl-5 text-sm">{titles.get(r.jobId)}</TD>
                    <TD className="text-[13px] text-muted-foreground">{TRIGGER[r.trigger] ?? r.trigger}</TD>
                    <TD className="tabular-nums">v{r.requirementsVersion}</TD>
                    <TD className="tabular-nums">
                      {formatNumber(r.applicationsEvaluated)} <span className="text-xs text-muted-foreground">in {r.durationMs} ms</span>
                    </TD>
                    <TD className="tabular-nums">{formatNumber(r.counts.meets)}</TD>
                    <TD className="pr-5 text-right text-[13px] text-muted-foreground">{relativeTime(r.at)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}

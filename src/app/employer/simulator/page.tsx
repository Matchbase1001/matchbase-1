import type { Metadata } from "next";
import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { SimulatorWorkbench } from "@/components/simulator/simulator-workbench";
import { Badge } from "@/components/ui/badge";
import { EmptyState, NoAccess, PageHeader, UpgradePrompt } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/url-filters";
import { hasFeature } from "@/lib/billing/plans";
import { requireEmployer, visibleJobs } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { userName } from "@/server/queries/employer";

export const metadata: Metadata = { title: "What-if Simulator" };

export default async function SimulatorPage({ searchParams }: PageProps<"/employer/simulator">) {
  const sp = await searchParams;
  const ctx = await requireEmployer();
  if (!ctx.can("scenarios:run")) return <NoAccess description="Your role can't run hiring scenarios. Ask an administrator if you need access." />;
  const gate = hasFeature(ctx.plan, "what_if_simulator", db().plans);
  if (!gate.allowed) return <UpgradePrompt feature="The What-if Simulator" reason={gate.reason} canManageBilling={ctx.can("billing:manage")} />;

  const state = db();
  const jobs = visibleJobs(ctx).filter((j) => j.status !== "draft");
  const appCounts = new Map<string, number>();
  for (const a of state.applications) if (a.orgId === ctx.org.id && a.stage !== "closed") appCounts.set(a.jobId, (appCounts.get(a.jobId) ?? 0) + 1);
  jobs.sort((a, b) => (appCounts.get(b.id) ?? 0) - (appCounts.get(a.id) ?? 0));

  const header = (
    <PageHeader
      title="What-if Simulator"
      badge={<Badge tone="intelligence">Simulation</Badge>}
      description="Test changes to a job's requirements against the applicants you already have. Nothing you do here changes the published job unless you explicitly apply a saved scenario."
    />
  );

  if (jobs.length === 0) {
    return (
      <>
        {header}
        <EmptyState
          icon={<FlaskConical />}
          title="No jobs to simulate"
          description="Publish a job and collect applications first."
          action={
            <Link href="/employer/jobs/new" className="text-sm font-medium text-primary hover:underline">
              Create a job
            </Link>
          }
        />
      </>
    );
  }

  const job = jobs.find((j) => j.id === sp.job) ?? jobs[0];
  const scenarios = state.hiringScenarios.filter((s) => s.jobId === job.id && s.orgId === ctx.org.id);
  const active = scenarios.find((s) => s.id === sp.scenario);
  const jobCtx = {
    currency: job.salary.currency,
    period: job.salary.period,
    country: job.location.country,
    location: { lat: job.location.lat, lng: job.location.lng, label: job.location.label },
    salaryMin: job.salary.min,
    salaryMax: job.salary.max,
  };

  return (
    <>
      {header}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <UrlSelect
          param="job"
          value={job.id}
          label="Job"
          resetParams={["scenario"]}
          className="w-full max-w-md"
          options={jobs.map((j) => ({ value: j.id, label: `${j.title} · ${(appCounts.get(j.id) ?? 0).toLocaleString("en")} active applicants` }))}
        />
        <Link href={`/employer/jobs/${job.id}?tab=requirements`} className="text-[13px] text-primary hover:underline">
          View live requirements
        </Link>
      </div>
      <SimulatorWorkbench
        key={`${job.id}:${active?.id ?? "live"}:${job.requirementsVersion}`}
        jobId={job.id}
        jobTitle={job.title}
        current={job.requirements}
        version={job.requirementsVersion}
        initial={active?.requirements ?? job.requirements}
        ctx={jobCtx}
        activeScenarioId={active?.id}
        canApply={ctx.can("scenarios:apply") && ctx.can("jobs:edit")}
        scenarios={scenarios.map((s) => ({
          id: s.id,
          name: s.name,
          createdBy: userName(s.createdBy),
          createdAt: s.createdAt,
          appliedAt: s.appliedAt,
          baseRequirementsVersion: s.baseRequirementsVersion,
        }))}
      />
    </>
  );
}

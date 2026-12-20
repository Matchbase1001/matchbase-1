import type { Metadata } from "next";
import Link from "next/link";
import { SimulatorWorkbench } from "@/components/simulator/simulator-workbench";
import { PageHeader } from "@/components/ui/misc";
import { requireEmployer, visibleJobs } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { listJobScenarios } from "@/server/actions/scenarios";
import { listOrgJobs } from "@/server/queries/hiring-data";

export const metadata: Metadata = { title: "Test requirement changes" };

export default async function SimulatorPage({ searchParams }: { searchParams: Promise<{ job?: string; scenario?: string }> }) {
  const ctx = await requireEmployer("scenarios:run");
  const sp = await searchParams;
  const jobs = dataMode() === "demo" ? visibleJobs(ctx).filter((job) => job.orgId === ctx.org.id) : await listOrgJobs(ctx);
  const job = jobs.find((item) => item.id === sp.job) ?? jobs[0];
  if (!job) {
    return <PageHeader title="Test requirement changes" description="Create a job first. The test opens from that job’s requirements." />;
  }
  const saved = await listJobScenarios(ctx.org.id, job.id);
  const stored = sp.scenario ? saved.find((scenario) => scenario.id === sp.scenario) : undefined;
  const scenarios = saved.map((scenario) => ({
    id: scenario.id,
    name: scenario.name,
    createdBy: scenario.createdBy,
    createdAt: scenario.createdAt,
    appliedAt: scenario.appliedAt,
    baseRequirementsVersion: scenario.baseRequirementsVersion,
  }));
  return (
    <div className="space-y-4">
      <PageHeader title="Test requirement changes" description={`${job.title}. Changes stay as a scenario until you apply them.`} />
      {jobs.length > 1 ? (
        <p className="flex flex-wrap gap-2 text-sm">
          {jobs.map((item) => (
            <Link key={item.id} className={item.id === job.id ? "font-medium text-foreground" : "text-primary hover:underline"} href={`/employer/simulator?job=${item.id}`}>
              {item.title}
            </Link>
          ))}
        </p>
      ) : null}
      {sp.scenario && !stored ? (
        <p className="text-sm">That saved scenario is not on this job. The editor is showing the live requirements, not a loaded scenario.</p>
      ) : null}
      <SimulatorWorkbench
        key={`${job.id}:${stored?.id ?? "live"}:${stored?.baseRequirementsVersion ?? job.requirementsVersion}`}
        jobId={job.id}
        jobTitle={job.title}
        current={job.requirements}
        version={job.requirementsVersion}
        initial={stored?.requirements ?? job.requirements}
        ctx={{
          currency: job.salary?.currency ?? "AUD",
          period: job.salary?.period ?? "year",
          country: job.location.country,
          location: { lat: job.location.lat, lng: job.location.lng, label: job.location.label },
          salaryMin: job.salary?.min,
          salaryMax: job.salary?.max,
        }}
        scenarios={scenarios}
        activeScenarioId={stored?.id}
        canApply={ctx.can("scenarios:apply")}
      />
    </div>
  );
}

import type { Metadata } from "next";
import { ApplicationsView } from "@/components/applications/applications-view";
import { requireEmployer } from "@/server/auth/session";
import { getOrgJob } from "@/server/queries/hiring-data";

export const metadata: Metadata = { title: "Applications" };

export default async function JobApplicationsPage({ params, searchParams }: PageProps<"/employer/jobs/[id]/applications">) {
  const { id } = await params;
  const ctx = await requireEmployer("applications:view");
  const job = await getOrgJob(ctx, id);
  return <ApplicationsView ctx={ctx} sp={await searchParams} basePath={`/employer/jobs/${job.id}/applications`} jobId={job.id} />;
}

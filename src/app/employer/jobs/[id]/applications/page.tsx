import type { Metadata } from "next";
import { ApplicationsView } from "@/components/applications/applications-view";
import { assertJobAccess, requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";

export const metadata: Metadata = { title: "Applications" };

export default async function JobApplicationsPage({ params, searchParams }: PageProps<"/employer/jobs/[id]/applications">) {
  const { id } = await params;
  const ctx = await requireEmployer("applications:view");
  const job = assertJobAccess(
    ctx,
    db().jobs.find((j) => j.id === id),
  );
  return <ApplicationsView ctx={ctx} sp={await searchParams} basePath={`/employer/jobs/${job.id}/applications`} jobId={job.id} />;
}

import { notFound, redirect } from "next/navigation";
import { publicApplicationPath } from "@/lib/jobs/public-link";
import { isBetaMode } from "@/server/beta/mode";
import { getPublicJobById } from "@/server/queries/hiring-data";

export default async function MatchRedirect({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  if (await isBetaMode()) {
    const advert = await getPublicJobById(jobId);
    if (!advert) notFound();
    redirect(publicApplicationPath(advert.job.slug));
  }
  redirect(`/candidate/jobs/${jobId}`);
}

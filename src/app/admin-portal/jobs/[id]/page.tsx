import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ListingModeration } from "@/components/admin-portal/actions";
import { canRestoreListing } from "@/lib/admin-portal/view";
import { formatDate } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../../data";

export const metadata: Metadata = { title: "Job · Admin portal" };

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const job = state.jobs.find((item) => item.id === id);
  if (!job) notFound();
  const org = state.organisations.find((item) => item.id === job.orgId);
  const applications = state.applications.filter((application) => application.jobId === job.id);
  const restore = org ? canRestoreListing(org, job) : { ok: false as const, reason: "The employer record is missing." };
  const changes: { change: "pause" | "close" | "restore"; label: string }[] = [];
  if (job.status === "open") {
    changes.push({ change: "pause", label: "Pause listing" }, { change: "close", label: "Close listing" });
  } else if (job.status === "paused") {
    changes.push({ change: "close", label: "Close listing" });
    if (restore.ok) changes.push({ change: "restore", label: "Restore listing" });
  } else if (job.status === "closed" && restore.ok) {
    changes.push({ change: "restore", label: "Restore listing" });
  }

  return (
    <div className="max-w-3xl">
      <p className="text-sm text-muted-foreground"><Link href="/admin-portal/jobs" className="hover:underline">Jobs</Link></p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy">{job.title}</h1>
      <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-muted-foreground">Employer</dt><dd>{org ? <Link href={`/admin-portal/employers/${org.id}`} className="text-primary hover:underline">{org.name}</Link> : "Unknown"}</dd></div>
        <div><dt className="text-muted-foreground">Location</dt><dd>{job.location.city}, {job.location.country}</dd></div>
        <div><dt className="text-muted-foreground">Status</dt><dd>{job.status}</dd></div>
        <div><dt className="text-muted-foreground">Created</dt><dd>{formatDate(job.createdAt)}</dd></div>
        <div><dt className="text-muted-foreground">Applications</dt><dd>{applications.length}</dd></div>
        <div><dt className="text-muted-foreground">Report status</dt><dd>Not recorded on the job</dd></div>
      </dl>
      {job.description ? <p className="mt-4 max-w-2xl text-sm text-muted-foreground">{job.description}</p> : null}
      {changes.length ? <ListingModeration jobId={job.id} changes={changes} /> : (
        <p className="mt-6 text-sm text-muted-foreground">
          {job.status === "draft" ? "Drafts stay with the employer. This screen does not publish them." : restore.ok ? "No moderation action is available." : restore.reason}
        </p>
      )}
    </div>
  );
}

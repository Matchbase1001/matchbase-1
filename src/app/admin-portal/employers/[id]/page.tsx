import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BusinessReviewForm } from "@/components/admin-portal/actions";
import { businessStatusLabel } from "@/lib/admin-portal/view";
import { VERIFICATION_LABELS, verificationStatus } from "@/lib/abn/legitimacy";
import { formatDate } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../../data";

export const metadata: Metadata = { title: "Employer · Admin portal" };

export default async function EmployerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const org = state.organisations.find((item) => item.id === id);
  if (!org) notFound();
  const members = state.members.filter((member) => member.orgId === org.id);
  const jobs = state.jobs.filter((job) => job.orgId === org.id);
  const status = verificationStatus(org);
  const application = org.verification?.application;

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <p className="text-sm text-muted-foreground"><Link href="/admin-portal/employers" className="hover:underline">Employers</Link></p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy">{org.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{businessStatusLabel(org)}{org.suspendedAt ? " · Suspended" : ""} · Registered {formatDate(org.createdAt)}</p>
      </div>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Business details</h2>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Legal name</dt><dd>{org.legalName || "Not stored"}</dd></div>
          <div><dt className="text-muted-foreground">Trading name</dt><dd>{org.tradingName || application?.business?.tradingName || "Not stored"}</dd></div>
          <div><dt className="text-muted-foreground">ABN</dt><dd>{org.abn || org.verification?.checkedAbn || "Not stored"}</dd></div>
          <div><dt className="text-muted-foreground">Industry</dt><dd>{org.industry || "Not stored"}</dd></div>
          <div><dt className="text-muted-foreground">Headquarters</dt><dd>{org.headquarters || application?.business?.address || "Not stored"}</dd></div>
          <div><dt className="text-muted-foreground">Verification</dt><dd>{VERIFICATION_LABELS[status].label}</dd></div>
        </dl>
        {org.verification?.reason ? <p className="mt-3 text-sm text-muted-foreground">{org.verification.reason}</p> : null}
        {org.verification?.abr ? (
          <p className="mt-2 text-sm text-muted-foreground">ABR: {org.verification.abr.result}{org.verification.abr.legalName ? ` · ${org.verification.abr.legalName}` : ""}{org.verification.abr.abnStatus ? ` · ${org.verification.abr.abnStatus}` : ""}</p>
        ) : null}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">People</h2>
        <ul className="space-y-1 text-sm">
          {members.map((member) => {
            const user = state.users.find((item) => item.id === member.userId);
            return (
              <li key={member.id}>
                {user ? <Link href={`/admin-portal/users/${user.id}`} className="text-primary hover:underline">{user.name}</Link> : member.userId}
                <span className="ml-2 text-muted-foreground">{user?.email} · {member.role.replaceAll("_", " ")}</span>
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Jobs</h2>
        {jobs.length === 0 ? <p className="text-sm text-muted-foreground">No jobs stored.</p> : (
          <ul className="space-y-1 text-sm">
            {jobs.map((job) => (
              <li key={job.id}>
                <Link href={`/admin-portal/jobs/${job.id}`} className="text-primary hover:underline">{job.title}</Link>
                <span className="ml-2 text-muted-foreground">{job.status} · {job.location.city}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <BusinessReviewForm orgId={org.id} />
    </div>
  );
}

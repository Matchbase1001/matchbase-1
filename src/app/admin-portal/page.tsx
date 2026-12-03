import type { Metadata } from "next";
import Link from "next/link";
import { MetricTile, MetricTileGrid } from "@/components/shell/app-page";
import { EmptyState } from "@/components/ui/misc";
import { verificationStatus } from "@/lib/abn/legitimacy";
import { pendingEmploymentEvidence } from "@/lib/admin-portal/view";
import { formatDate } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "./data";

export const metadata: Metadata = { title: "Admin portal", robots: { index: false, follow: false } };

export default async function PortalHomePage() {
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;

  const candidates = state.candidates.filter((candidate) => !candidate.applicantOnly);
  const employers = state.organisations;
  const openJobs = state.jobs.filter((job) => job.status === "open");
  const pendingBusiness = employers.filter((org) => verificationStatus(org) === "pending_review");
  const pendingEvidence = pendingEmploymentEvidence(state.candidates);
  const identityPending = state.candidates.filter((candidate) => candidate.identityVerification?.status === "processing");
  const pendingCases = pendingBusiness.length + pendingEvidence.length + identityPending.length;
  const openReports = (state.supportIssues ?? []).filter((issue) => issue.kind === "abuse_report" && issue.status === "open");
  const recent = [...state.users].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6);

  return (
    <div>
      <h1 className="mb-5 text-2xl font-semibold tracking-tight text-navy">Overview</h1>
      <MetricTileGrid>
        <MetricTile href="/admin-portal/candidates" label="Candidates" value={candidates.length} sub="Profiles, excluding import-only applicants" />
        <MetricTile href="/admin-portal/employers" label="Employers" value={employers.length} sub="Organisations on Matchbase" />
        <MetricTile href="/admin-portal/users" label="Users" value={state.users.length} sub="Accounts that can sign in" />
        <MetricTile href="/admin-portal/jobs?status=open" label="Active job listings" value={openJobs.length} sub="Status is open" />
        <MetricTile href="/admin-portal/jobs" label="Applications" value={state.applications.length} sub="Applications stored against jobs" />
        <MetricTile href="/admin-portal/verification" label="Pending verification" value={pendingCases} sub="Business review, evidence, or an identity check in progress" alert={pendingCases > 0} />
        <MetricTile href="/admin-portal/reports" label="Stored reports" value={openReports.length} sub="Support records marked as reports. They are not linked to a job or account." />
      </MetricTileGrid>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Recently registered users</h2>
        {recent.length === 0 ? (
          <EmptyState title="No users yet" />
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {recent.map((account) => (
              <li key={account.id}>
                <Link href={`/admin-portal/users/${account.id}`} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-surface-subtle">
                  <span>
                    <span className="font-medium">{account.name}</span>
                    <span className="ml-2 text-muted-foreground">{account.email}</span>
                  </span>
                  <span className="text-muted-foreground">{formatDate(account.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

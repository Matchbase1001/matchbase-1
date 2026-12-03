import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/misc";
import { PortalHeading } from "@/components/admin-portal/bits";
import { formatDate } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../data";

export const metadata: Metadata = { title: "Reports · Admin portal" };

export default async function ReportsPage() {
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const reports = (state.supportIssues ?? []).filter((issue) => issue.kind === "abuse_report");

  return (
    <div>
      <PortalHeading
        title="Reports"
        description="Matchbase does not store a report against a job or account. The only related records are support issues with a subject, an open or resolved status, and a created date. There is no reporter, reason, target, or resolution note, so this screen cannot dismiss a report or moderate from it."
      />
      {reports.length === 0 ? (
        <EmptyState title="No report records" description="Nothing is stored with the abuse-report kind." />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {reports.map((issue) => (
            <li key={issue.id} className="px-3 py-2.5 text-sm">
              <p className="font-medium">{issue.subject}</p>
              <p className="text-muted-foreground">{issue.status} · {formatDate(issue.createdAt)} · Not linked to a job or account</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

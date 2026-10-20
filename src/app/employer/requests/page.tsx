import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { RequestActions } from "@/components/workforce/actions";

export const metadata: Metadata = { title: "Recruitment requests" };

export default async function RequestsPage() {
  const ctx = await requireEmployer();
  if (!ctx.can("requests:submit") && !ctx.can("requests:approve")) return <EmptyState title="No access" description="Your access does not include recruitment requests." />;
  const state = wf(db());
  const rows = (state.recruitmentRequests ?? []).filter((r) => r.orgId === ctx.org.id);
  return (
    <>
      <PageHeader title="Hiring approvals" description="Recruitment requests from roster gaps. External cover needs approval by a different approver (owners may use the audited exception). An approved request is not an approved hire. Creating a job from a request is retry-safe and uses the existing job pipeline." />
      {!rows.length ? <EmptyState title="No requests yet" description="Open Roster, review internal options, then request external cover for a gap." /> : (
        <div className="space-y-4">
          {rows.map((r) => (
            <Card key={r.id}>
              <CardHeader><CardTitle className="flex flex-wrap gap-2">{r.roleTitle} · {r.workplaceLabel} <Badge tone={r.status === "approved" || r.status === "recruiting" ? "positive" : r.status === "rejected" ? "danger" : "warning"}>{r.status}</Badge></CardTitle>
                <p className="text-sm text-muted-foreground">Needs {r.requiredHeadcount} · starts {r.intendedStartDate} · submitted by {state.users.find((u) => u.id === r.submittedBy)?.name ?? r.submittedBy}{r.approvedBy ? ` · decided by ${state.users.find((u) => u.id === r.approvedBy)?.name ?? r.approvedBy}` : ""}{r.sameApproverException ? " · owner exception" : ""}</p>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p><span className="font-medium">Internal review:</span> {r.internalReviewSummary}</p>
                <p><span className="font-medium">Justification:</span> {r.justification}</p>
                {r.jobId ? <p><Link className="text-primary hover:underline" href={`/employer/jobs/${r.jobId}`}>Open linked job</Link></p> : null}
                <RequestActions requestId={r.id} status={r.status} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

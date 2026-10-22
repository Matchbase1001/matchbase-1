import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/misc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";

export const metadata: Metadata = { title: "Hiring overview" };

/**
 * Hiring home: decisions due, approvals waiting, upcoming interviews and
 * vacancies needing attention. Recruitment requests live here as Hiring
 * approvals — a workflow with an audit trail, not another primary tab.
 * Approving a request never hires anyone or confirms a shift.
 */
export default async function HiringOverviewPage() {
  const ctx = await requireEmployer();
  const state = wf(db());
  const orgId = ctx.org.id;
  const approvals = (state.recruitmentRequests ?? []).filter((r) => r.orgId === orgId && r.status === "submitted");
  const upcomingInterviews = (state.interviews ?? [])
    .filter((i) => i.status === "confirmed" || i.status === "proposed" || i.status === "reschedule_requested")
    .filter((i) => state.applications.some((a) => a.id === i.applicationId && a.orgId === orgId))
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .slice(0, 5);
  const openJobs = state.jobs.filter((j) => j.orgId === orgId && j.status === "open");
  const decisionsDue = state.applications.filter((a) => a.orgId === orgId && (a.stage === "ready_for_review" || a.stage === "shortlisted"));
  const jobTitle = (appId: string) => {
    const app = state.applications.find((a) => a.id === appId);
    return app ? (state.jobs.find((j) => j.id === app.jobId)?.title ?? "Role") : "Role";
  };

  return (
    <>
      <PageHeader title="Hiring overview" description="Decisions due, approvals waiting and what's next across your vacancies. One action per row." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Hiring approvals {approvals.length ? `(${approvals.length} waiting)` : ""}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {approvals.length === 0 ? <p className="text-sm text-muted-foreground">No approvals waiting. Requests from roster gaps appear here for an authorised approver.</p> : approvals.map((r) => (
              <p key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{r.roleTitle} · {r.workplaceLabel} · needs {r.requiredHeadcount}</span>
                <Link href="/employer/requests" className="font-medium text-primary hover:underline">Review</Link>
              </p>
            ))}
            <p className="text-xs text-muted-foreground">Approval starts a vacancy workflow — it does not hire anyone or confirm a shift. <Link href="/employer/requests" className="text-primary hover:underline">All hiring approvals</Link></p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Decisions due ({decisionsDue.length})</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {decisionsDue.length === 0 ? <p className="text-sm text-muted-foreground">No applications waiting for review.</p> : decisionsDue.slice(0, 5).map((a) => (
              <p key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{jobTitle(a.id)} · {a.stage.replaceAll("_", " ")}</span>
                <Link href={`/employer/candidates/${a.id}`} className="font-medium text-primary hover:underline">Review</Link>
              </p>
            ))}
            <p className="text-xs text-muted-foreground"><Link href="/employer/candidates" className="text-primary hover:underline">Open Talent</Link> for the full applicant list.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Upcoming interviews</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {upcomingInterviews.length === 0 ? <p className="text-sm text-muted-foreground">No interviews scheduled.</p> : upcomingInterviews.map((i) => (
              <p key={i.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{jobTitle(i.applicationId)} · {new Date(i.scheduledAt).toLocaleString("en-AU")}</span>
                <Link href="/employer/interviews" className="font-medium text-primary hover:underline">Open</Link>
              </p>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Vacancies ({openJobs.length} open)</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {openJobs.length === 0 ? <p className="text-sm text-muted-foreground">No open vacancies.</p> : openJobs.slice(0, 5).map((j) => (
              <p key={j.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{j.title} · {state.applications.filter((a) => a.jobId === j.id).length} applications</span>
                <Link href={`/employer/jobs/${j.id}`} className="font-medium text-primary hover:underline">Open</Link>
              </p>
            ))}
            <p className="text-xs text-muted-foreground"><Link href="/employer/jobs" className="text-primary hover:underline">All jobs</Link></p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { CheckCircle2 } from "lucide-react";
import { ClarificationCard } from "@/components/candidate/clarification-card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";
import { CANDIDATE_STAGE } from "@/lib/domain/labels";
import { formatDate, isPast } from "@/lib/utils";
import { APPLICANT_STATUS_PURPOSE, verifyToken } from "@/server/auth/tokens";
import { db } from "@/server/demo/store";

export const metadata: Metadata = { title: "Application status", robots: { index: false }, referrer: "no-referrer" };

export default async function StatusPage({ params }: PageProps<"/status/[token]">) {
  const { token } = await params;
  const appId = verifyToken(APPLICANT_STATUS_PURPOSE, token);
  const state = db();
  const app = appId ? state.applications.find((a) => a.id === appId) : undefined;
  if (!app) {
    return <EmptyState title="This link is invalid or has expired" description="Status links are private and expire after 90 days. Contact the employer if you need help with your application." />;
  }
  const job = state.jobs.find((j) => j.id === app.jobId)!;
  const org = state.organisations.find((o) => o.id === app.orgId)!;
  const stage = CANDIDATE_STAGE[app.stage];
  const clars = state.clarifications.filter((c) => c.applicationId === app.id);
  const pending = clars.filter((c) => c.status === "pending");
  const answered = clars.filter((c) => c.status === "answered");

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">{org.name}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{job.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <Badge tone={stage.tone}>{stage.label}</Badge>
          <span className="text-muted-foreground">{stage.hint}</span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Applied {formatDate(app.appliedAt)}. This page is private to you — don&apos;t share the link.</p>
      </div>

      {pending.length ? (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">{pending.length === 1 ? "A quick question" : `${pending.length} quick questions`}</h2>
          {pending.map((c) => (
            <ClarificationCard
              key={c.id}
              token={token}
              item={{
                id: c.id,
                question: c.question,
                reason: c.reason,
                answerType: c.answerType,
                options: c.options,
                dueAt: c.dueAt,
                overdue: isPast(c.dueAt),
                orgName: org.name,
                jobTitle: job.title,
              }}
            />
          ))}
        </section>
      ) : (
        <p className="flex items-center gap-2 rounded-lg bg-positive-bg p-3 text-sm text-positive-fg">
          <CheckCircle2 className="size-4" aria-hidden /> Nothing needed from you right now.
        </p>
      )}

      {answered.length ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold">Your answers</h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-sm">
            {answered.map((c) => (
              <li key={c.id} className="flex justify-between gap-4 px-4 py-3">
                <span>{c.question}</span>
                <span className="shrink-0 font-medium">{typeof c.response?.value === "boolean" ? (c.response.value ? "Yes" : "No") : String(c.response?.value ?? "")}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

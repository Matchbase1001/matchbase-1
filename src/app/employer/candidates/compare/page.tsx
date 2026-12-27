import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CriterionIcon, EssentialBadge, EvidenceBadge, ScoreMeter, StageBadge } from "@/components/matching/status";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { SOURCE_CHANNEL_LABELS } from "@/lib/domain/labels";
import type { Application, MatchResult, Requirement } from "@/lib/domain/types";
import { formatDate } from "@/lib/utils";
import { assertJobAccess, requireEmployer } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { attachCandidatePhoto } from "@/server/queries/candidate-photo";
import { getMatch, matchApplication } from "@/server/services/matching";

export const metadata: Metadata = { title: "Compare candidates" };

function RequirementRows({ title, reqs, cols }: { title: string; reqs: Requirement[]; cols: { app: { id: string }; match: MatchResult }[] }) {
  if (!reqs.length) return null;
  return (
    <>
      <TR>
        <TD colSpan={cols.length + 1} className="bg-surface-subtle pl-5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {title}
        </TD>
      </TR>
      {reqs.map((r) => (
        <TR key={r.id}>
          <TH scope="row" className="w-56 pl-5 align-top text-[13px] font-medium whitespace-normal text-foreground normal-case">
            {r.label}
            {r.kind === "preferred" ? <span className="block text-xs font-normal text-muted-foreground">Weight {r.weight}</span> : null}
          </TH>
          {cols.map(({ app, match }) => {
            const c = match.criteria.find((x) => x.requirementId === r.id);
            return (
              <TD key={app.id} className="align-top">
                {c ? (
                  <div className="flex gap-2">
                    <CriterionIcon status={c.status} className="mt-0.5 shrink-0" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-[13px] leading-snug">{c.explanation}</p>
                      {c.evidence ? <EvidenceBadge source={c.evidence.source} /> : null}
                    </div>
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">Not evaluated</span>
                )}
              </TD>
            );
          })}
        </TR>
      ))}
    </>
  );
}

export default async function ComparePage({ searchParams }: PageProps<"/employer/candidates/compare">) {
  const ctx = await requireEmployer("applications:view");
  const sp = await searchParams;
  const raw = typeof sp.ids === "string" ? sp.ids : "";
  const ids = [...new Set(raw.split(",").filter(Boolean))].slice(0, 4);
  const live = dataMode() === "supabase";
  const hiring = getHiringRepo();
  const state = live ? null : db();

  if (ids.length < 2) {
    return (
      <>
        <PageHeader eyebrow="Hiring" title="Side-by-side match" description="Line applicants up against one job's requirements before you decide." />
        <EmptyState
          title="Select two to four applicants"
          description="Tick applicants in a job's application list, then choose Compare."
          action={
            <Link href="/employer/jobs" className="text-sm font-medium text-primary hover:underline">
              Go to jobs
            </Link>
          }
        />
      </>
    );
  }

  const apps: Application[] = [];
  for (const id of ids) {
    const app = live ? await hiring.getApplication(ctx.org.id, id) : state!.applications.find((a) => a.id === id);
    if (!app) notFound();
    assertJobAccess(ctx, live ? ((await hiring.getJob(ctx.org.id, app.jobId)) ?? undefined) : state!.jobs.find((j) => j.id === app.jobId));
    apps.push(app);
  }
  const jobIds = new Set(apps.map((a) => a.jobId));
  if (jobIds.size > 1) {
    return (
      <>
        <PageHeader eyebrow="Hiring" title="Side-by-side match" description="Comparisons need applicants from the same job." />
        <EmptyState title="These applications are for different jobs" description="Comparisons are made against one job's requirements. Select applicants from the same job." />
      </>
    );
  }
  const job = live ? await hiring.getJob(ctx.org.id, apps[0].jobId) : state!.jobs.find((j) => j.id === apps[0].jobId);
  if (!job) notFound();
  const cols = [];
  for (const app of apps) {
    const cand = live ? await attachCandidatePhoto(await hiring.getCandidate(app.candidateId)) : state!.candidates.find((c) => c.id === app.candidateId);
    if (!cand) notFound();
    cols.push({
      app,
      cand,
      match: live ? matchApplication(job, app) : getMatch(job, app.id)!,
    });
  }
  const essentials = job.requirements.filter((r) => r.kind === "essential");
  const preferred = job.requirements.filter((r) => r.kind === "preferred").sort((a, b) => b.weight - a.weight);

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        breadcrumbs={[{ label: "Jobs", href: "/employer/jobs" }, { label: job.title, href: `/employer/jobs/${job.id}/applications` }, { label: "Compare" }]}
        title="Side-by-side match"
        description="Lined up against this job's requirements. Unknown stays unknown — your team makes the call."
      />
      <Card>
        <CardContent className="overflow-x-auto px-0 py-0">
          <Table className="table-fixed">
            <THead>
              <TR>
                <TH className="w-56 pl-5">Requirement</TH>
                {cols.map(({ app, cand }) => (
                  <TH key={app.id} className="normal-case">
                    <Link href={`/employer/candidates/${app.id}`} className="flex items-center gap-2 py-1 text-sm font-semibold text-foreground hover:text-primary">
                      <Avatar name={cand.fullName} src={cand.photo ? `/employer/candidates/${app.id}/photo?v=${encodeURIComponent(cand.photo.uploadedAt)}` : undefined} className="size-7 text-[11px]" />
                      <span className="truncate">{cand.fullName}</span>
                    </Link>
                  </TH>
                ))}
              </TR>
            </THead>
            <TBody>
              <TR>
                <TH scope="row" className="pl-5 text-[13px] font-medium text-foreground normal-case">
                  Essentials
                </TH>
                {cols.map(({ app, match }) => (
                  <TD key={app.id}>
                    <EssentialBadge outcome={match.essential} />
                  </TD>
                ))}
              </TR>
              <TR>
                <TH scope="row" className="pl-5 text-[13px] font-medium text-foreground normal-case">
                  Preferred match
                </TH>
                {cols.map(({ app, match }) => (
                  <TD key={app.id}>
                    <ScoreMeter score={match.preferenceScore} coverage={match.preferenceCoverage} compact />
                  </TD>
                ))}
              </TR>
              <TR>
                <TH scope="row" className="pl-5 text-[13px] font-medium text-foreground normal-case">
                  Stage
                </TH>
                {cols.map(({ app }) => (
                  <TD key={app.id}>
                    <StageBadge stage={app.stage} />
                  </TD>
                ))}
              </TR>
              <TR>
                <TH scope="row" className="pl-5 text-[13px] font-medium text-foreground normal-case">
                  Applied
                </TH>
                {cols.map(({ app }) => (
                  <TD key={app.id} className="text-[13px] text-muted-foreground">
                    {formatDate(app.appliedAt)} · {SOURCE_CHANNEL_LABELS[app.source]}
                  </TD>
                ))}
              </TR>
              <TR>
                <TH scope="row" className="pl-5 text-[13px] font-medium text-foreground normal-case">
                  Still unknown
                </TH>
                {cols.map(({ app, match }) => (
                  <TD key={app.id} className="text-[13px]">
                    {match.missing.length ? `${match.missing.length} item${match.missing.length === 1 ? "" : "s"}` : <span className="text-muted-foreground">Nothing</span>}
                  </TD>
                ))}
              </TR>
              <RequirementRows title="Essential requirements" reqs={essentials} cols={cols} />
              <RequirementRows title="Preferred requirements" reqs={preferred} cols={cols} />
            </TBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}

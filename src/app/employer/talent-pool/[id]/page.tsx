import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { CandidateProfileView } from "@/components/candidate/profile-view";
import { EssentialBadge, ScoreMeter } from "@/components/matching/status";
import { InviteDialog, PoolMenu } from "@/components/talent/talent-actions";
import { InviteToCompany } from "@/components/employer/invite-to-company";
import { effectiveInvitationStatus } from "@/server/services/employment-invitations";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NoAccess, PageHeader, UpgradePrompt } from "@/components/ui/misc";
import { DEFAULT_PLANS, hasFeature } from "@/lib/billing/plans";
import { profileToFacts } from "@/lib/forms/questions";
import { evaluateApplication } from "@/lib/matching/evaluate";
import { hoursFit } from "@/lib/matching/hours-fit";
import { requireEmployer, visibleJobs } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { listOrgJobs } from "@/server/queries/hiring-data";
import { isDiscoverableBy, recordProfileView, toPreview } from "@/server/queries/marketplace";
import { existingInvitationFor as demoExistingInvitation } from "@/server/services/employment-invitations";
import { evaluateOptions } from "@/server/services/matching";
import { loadManageWorkspace } from "@/server/queries/manage-workspace";

export const metadata: Metadata = { title: "Candidate preview" };

export default async function TalentPreviewPage({ params, searchParams }: PageProps<"/employer/talent-pool/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const ctx = await requireEmployer();
  const manage = await loadManageWorkspace(ctx.org);
  if (!ctx.can("marketplace:search")) return <NoAccess description="Your role can't search the talent marketplace." />;
  const gate = hasFeature(ctx.plan, "marketplace_discovery", dataMode() === "supabase" ? DEFAULT_PLANS : db().plans);
  if (!gate.allowed) return <UpgradePrompt feature="Talent marketplace discovery" reason={gate.reason} canManageBilling={ctx.can("billing:manage")} />;

  const live = dataMode() === "supabase";
  const hiring = getHiringRepo();
  const state = live ? null : db();
  const c = live ? await hiring.getCandidate(id) : state!.candidates.find((x) => x.id === id);
  // Consent / visibility re-checked at view time — same rule as invite/actions.
  if (!c || !isDiscoverableBy(c, ctx.org.id)) notFound();

  await recordProfileView(ctx.org.id, ctx.user.id, c.id);

  const returnKeys = ["q", "city", "day", "minYears", "pool", "job", "essential", "page"] as const;
  const backParams = new URLSearchParams();
  for (const k of returnKeys) {
    const v = str(k);
    if (v) backParams.set(k, v);
  }
  const backQs = backParams.toString();
  const backHref = backQs ? `/employer/talent-pool?${backQs}` : "/employer/talent-pool";
  const listRank = Number(str("rank")) || undefined;
  const jobId = str("job");
  const job = jobId ? (live ? await hiring.getJob(ctx.org.id, jobId) : state!.jobs.find((j) => j.id === jobId && j.orgId === ctx.org.id && j.status === "open")) ?? undefined : undefined;
  const openJob = job?.status === "open" ? job : undefined;

  const p = toPreview(c);
  if (openJob) {
    const match = evaluateApplication(
      {
        applicationId: `marketplace:${c.id}`,
        jobId: openJob.id,
        requirementsVersion: openJob.requirementsVersion,
        requirements: openJob.requirements,
        facts: profileToFacts(c),
      },
      evaluateOptions(openJob),
    );
    p.rank = listRank;
    p.match = {
      essential: match.essential,
      preferenceScore: match.preferenceScore,
      preferenceCoverage: match.preferenceCoverage,
      hoursFit: hoursFit({ jobHours: openJob.weeklyHours, preferredHours: c.preferences.weeklyHours, availability: c.availability }),
      summary: match.summary,
      missingCount: match.missing.length,
    };
  } else if (listRank) {
    p.rank = listRank;
  }

  const pools = live ? await hiring.listTalentPools(ctx.org.id) : state!.talentPools.filter((tp) => tp.orgId === ctx.org.id);
  const openJobs = (live ? await listOrgJobs(ctx) : visibleJobs(ctx))
    .filter((j) => j.status === "open")
    .map((j) => ({ id: j.id, title: j.title }));
  const invitationState = live ? await (await import("@/server/payroll/live-workspace")).payrollWorkspace(ctx.org, ctx.user) : state!;
  const existingInv = demoExistingInvitation(invitationState, ctx.org.id, c.id, manage.workplace?.id);
  const existingProp = existingInv ? { id: existingInv.id, status: effectiveInvitationStatus(existingInv), roleTitle: existingInv.roleTitle } : null;

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        breadcrumbs={[{ label: "Talent pool", href: backHref }, { label: p.alias }]}
        title={p.alias}
        badge={<Badge tone="intelligence">Marketplace preview</Badge>}
        description={
          openJob
            ? `Shared for discovery against ${openJob.title}${listRank ? ` · list position #${listRank}` : ""}. Preference alignment is not a hiring probability. Name and contact stay private until they apply.`
            : "Shared for discovery. Name, contact, and exact location stay private until they apply."
        }
        actions={
          <>
            <ButtonBack href={backHref} />
            <PoolMenu candidateId={c.id} pools={pools.map((tp) => ({ id: tp.id, name: tp.name, has: tp.candidateIds.includes(c.id) }))} />
            {ctx.can("marketplace:invite") ? <InviteDialog candidateId={c.id} alias={p.alias} jobs={openJobs} orgName={ctx.org.name} preferredJobId={openJob?.id} /> : null}
            {ctx.can("marketplace:invite") ? (
              <InviteToCompany
                candidateId={c.id}
                candidateName={p.alias}
                companyName={ctx.org.name}
                jobs={openJobs}
                existing={existingProp}
                workplaces={(ctx.org.workplaces ?? []).map((item) => ({ id: item.id, label: item.label }))}
                selectedWorkplaceId={manage.workplace?.id}
              />
            ) : null}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <CandidateProfileView
            candidate={c}
            email=""
            discoverable
            alias={p.alias}
            coverImageUrl={c.cover?.kind === "upload" ? `/employer/talent-pool/${c.id}/cover?v=${encodeURIComponent(c.cover.uploadedAt)}` : undefined}
          />
          {p.match ? (
            <Card>
              <CardHeader>
                <CardTitle>Vacancy alignment</CardTitle>
                <CardDescription>
                  Against {openJob!.title}. Essentials and preferences are scored separately; unknown evidence is never a fail. This is preference alignment — not a hiring probability.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <EssentialBadge outcome={p.match.essential} />
                  <ScoreMeter score={p.match.preferenceScore} coverage={p.match.preferenceCoverage} />
                </div>
                <p className="text-sm text-muted-foreground">{p.match.summary}</p>
                <p className="text-sm text-muted-foreground" title={p.match.hoursFit.explanation}>
                  Hours: {p.match.hoursFit.explanation}
                </p>
              </CardContent>
            </Card>
          ) : null}
        </div>
        <div className="space-y-4">
          <p className="flex gap-2 rounded-lg bg-intelligence-soft/50 p-3 text-xs text-intelligence-text">
            <ShieldCheck className="size-4 shrink-0" aria-hidden />
            Your view of this preview has been recorded. The candidate can see which organisations viewed their profile.
          </p>
        </div>
      </div>
    </>
  );
}

function ButtonBack({ href }: { href: string }) {
  return (
    <Link href={href} className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-3 text-sm font-medium text-foreground hover:bg-neutral-bg">
      Back to list
    </Link>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Briefcase, ShieldCheck } from "lucide-react";
import { AvailabilityView } from "@/components/matching/availability-view";
import { EssentialBadge, ScoreMeter } from "@/components/matching/status";
import { InviteDialog, PoolMenu } from "@/components/talent/talent-actions";
import { InviteToCompany } from "@/components/employer/invite-to-company";
import { effectiveInvitationStatus, existingInvitationFor } from "@/server/services/employment-invitations";
import { PreviewCard } from "@/components/talent/preview-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NoAccess, PageHeader, UpgradePrompt } from "@/components/ui/misc";
import { hasFeature } from "@/lib/billing/plans";
import { EMPLOYMENT_TYPE_LABELS, ARRANGEMENT_LABELS } from "@/lib/domain/labels";
import { profileToFacts } from "@/lib/forms/questions";
import { evaluateApplication } from "@/lib/matching/evaluate";
import { hoursFit } from "@/lib/matching/hours-fit";
import { formatDate } from "@/lib/utils";
import { requireEmployer, visibleJobs } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { isDiscoverableBy, recordProfileView, toPreview } from "@/server/queries/marketplace";
import { evaluateOptions } from "@/server/services/matching";

export const metadata: Metadata = { title: "Candidate preview" };

export default async function TalentPreviewPage({ params, searchParams }: PageProps<"/employer/talent-pool/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const ctx = await requireEmployer();
  if (!ctx.can("marketplace:search")) return <NoAccess description="Your role can't search the talent marketplace." />;
  const gate = hasFeature(ctx.plan, "marketplace_discovery", db().plans);
  if (!gate.allowed) return <UpgradePrompt feature="Talent marketplace discovery" reason={gate.reason} canManageBilling={ctx.can("billing:manage")} />;

  const state = db();
  const c = state.candidates.find((x) => x.id === id);
  // Consent / visibility re-checked at view time — same rule as invite/actions.
  if (!c || !isDiscoverableBy(c, ctx.org.id)) notFound();

  recordProfileView(ctx.org.id, ctx.user.id, c.id);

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
  const job = jobId ? state.jobs.find((j) => j.id === jobId && j.orgId === ctx.org.id && j.status === "open") : undefined;

  const p = toPreview(c);
  if (job) {
    const match = evaluateApplication(
      {
        applicationId: `marketplace:${c.id}`,
        jobId: job.id,
        requirementsVersion: job.requirementsVersion,
        requirements: job.requirements,
        facts: profileToFacts(c),
      },
      evaluateOptions(job),
    );
    p.rank = listRank;
    p.match = {
      essential: match.essential,
      preferenceScore: match.preferenceScore,
      preferenceCoverage: match.preferenceCoverage,
      hoursFit: hoursFit({ jobHours: job.weeklyHours, preferredHours: c.preferences.weeklyHours, availability: c.availability }),
      summary: match.summary,
      missingCount: match.missing.length,
    };
  } else if (listRank) {
    p.rank = listRank;
  }

  const pools = state.talentPools.filter((tp) => tp.orgId === ctx.org.id);
  const openJobs = visibleJobs(ctx)
    .filter((j) => j.status === "open")
    .map((j) => ({ id: j.id, title: j.title }));
  const prefs = c.preferences;
  const existingInv = existingInvitationFor(state, ctx.org.id, c.id);
  const existingProp = existingInv ? { id: existingInv.id, status: effectiveInvitationStatus(existingInv), roleTitle: existingInv.roleTitle } : null;

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        breadcrumbs={[{ label: "Talent pool", href: backHref }, { label: p.alias }]}
        title={p.alias}
        badge={<Badge tone="intelligence">Marketplace preview</Badge>}
        description={
          job
            ? `Shared for discovery against ${job.title}${listRank ? ` · list position #${listRank}` : ""}. Preference alignment is not a hiring probability. Name and contact stay private until they apply.`
            : "Shared for discovery. Name, contact, and exact location stay private until they apply."
        }
        actions={
          <>
            <ButtonBack href={backHref} />
            <PoolMenu candidateId={c.id} pools={pools.map((tp) => ({ id: tp.id, name: tp.name, has: tp.candidateIds.includes(c.id) }))} />
            {ctx.can("marketplace:invite") ? <InviteDialog candidateId={c.id} alias={p.alias} jobs={openJobs} orgName={ctx.org.name} preferredJobId={job?.id} /> : null}
            {ctx.can("marketplace:invite") ? <InviteToCompany candidateId={c.id} candidateName={p.alias} companyName={ctx.org.name} jobs={openJobs} existing={existingProp} /> : null}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <PreviewCard p={p} href={`/employer/talent-pool/${c.id}${backQs ? `?${backQs}` : ""}${listRank ? `${backQs ? "&" : "?"}rank=${listRank}` : ""}`} />
          {p.match ? (
            <Card>
              <CardHeader>
                <CardTitle>Vacancy alignment</CardTitle>
                <CardDescription>
                  Against {job!.title}. Essentials and preferences are scored separately; unknown evidence is never a fail. This is preference alignment — not a hiring probability.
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
          <Card>
            <CardHeader>
              <CardTitle>Experience</CardTitle>
              <CardDescription>Employer names are shown as industries to protect the candidate&apos;s current employment.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-3">
                {c.experience.map((e) => (
                  <li key={e.id} className="flex gap-3">
                    <Briefcase className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <div className="text-sm">
                      <p className="font-medium">{e.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {e.industry} · {formatDate(e.startDate, { month: "short", year: "numeric" })} – {e.endDate ? formatDate(e.endDate, { month: "short", year: "numeric" }) : "present"}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Weekly availability</CardTitle>
              <CardDescription>{p.availabilityFreshness.label}</CardDescription>
            </CardHeader>
            <CardContent>
              <AvailabilityView availability={c.availability} />
            </CardContent>
          </Card>
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Looking for</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {prefs.desiredTitles.length ? <p>{prefs.desiredTitles.join(", ")}</p> : null}
              <p className="text-muted-foreground">
                {[...prefs.employmentTypes.map((t) => EMPLOYMENT_TYPE_LABELS[t]), ...prefs.arrangements.map((a) => ARRANGEMENT_LABELS[a])].join(" · ") || "No preferences shared"}
              </p>
              {prefs.weeklyHours ? (
                <p className="text-muted-foreground">
                  {prefs.weeklyHours.min}–{prefs.weeklyHours.max} hours a week
                </p>
              ) : null}
              {prefs.startDate ? <p className="text-muted-foreground">Can start from {formatDate(prefs.startDate)}</p> : null}
            </CardContent>
          </Card>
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

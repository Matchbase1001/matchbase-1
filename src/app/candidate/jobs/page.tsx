import type { Metadata } from "next";
import Link from "next/link";
import { MapPin, Search, Sparkles } from "lucide-react";
import { PremiumGate } from "@/components/premium/premium-gate";
import { fitHeadline } from "@/components/candidate/two-way-fit";
import { JobsLocationFilter } from "@/components/candidate/jobs-location-filter";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { FindWorkSubnav } from "@/components/shell/find-work-subnav";
import { UrlSelect } from "@/components/ui/url-filters";
import { ARRANGEMENT_LABELS, formatEmploymentTypes } from "@/lib/domain/labels";
import { expandSkillTerms, matchedSkill } from "@/lib/domain/skill-match";
import type { Job } from "@/lib/domain/types";
import { formatSalaryRange } from "@/lib/matching/units";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";
import { brand } from "@/config/brand";
import { jobFit } from "@/server/queries/candidate";
import { loadCandidateJobSearch } from "@/server/queries/hiring-data";
import { isBetaMode } from "@/server/beta/mode";

export const metadata: Metadata = { title: "Jobs" };

export default async function CandidateJobsPage({ searchParams }: PageProps<"/candidate/jobs">) {
  const { user, candidate } = await requireCandidate();
  const premium = await hasPremium(user.id);
  const beta = await isBetaMode();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase() : "";
  const location = typeof sp.location === "string" ? sp.location.trim() : "";
  const locationQ = location.toLowerCase();
  const fit = typeof sp.fit === "string" ? sp.fit : "";
  const search = await loadCandidateJobSearch(candidate);
  const applied = search.appliedJobIds;
  const all = search.jobs.map((p) => p.job);
  const orgName = new Map(search.jobs.map((p) => [p.job.orgId, p.orgName]));
  const order = { meets: 0, insufficient_info: 1, needs_review: 2, does_not_meet: 3 };
  const matchesLocation = (j: (typeof all)[number]) => {
    if (!locationQ) return true;
    const haystack = `${j.location.city} ${j.location.label} ${j.location.country}`.toLowerCase();
    return haystack.includes(locationQ);
  };
  const recs = !candidate.notificationPrefs.jobRecommendations
    ? []
    : all
        .filter((j) => !applied.has(j.id))
        .map((job) => ({ job, orgName: orgName.get(job.orgId) ?? "", fit: jobFit(candidate, job) }))
        .filter((r) => r.fit.employerSide.essential !== "does_not_meet" && !r.fit.candidateSide.dimensions.some((d) => d.status === "misaligned" && (d.key === "location" || d.key === "arrangement")))
        .sort((a, b) => order[a.fit.employerSide.essential] - order[b.fit.employerSide.essential] || b.fit.candidateSide.alignedCount - a.fit.candidateSide.alignedCount)
        .slice(0, 4);
  const rows = all
    .filter((j) => !q || jobSearchText(j).includes(q))
    .filter(matchesLocation)
    .map((job) => ({ job, org: { name: orgName.get(job.orgId) ?? "Employer" }, fit: jobFit(candidate, job) }))
    .filter((r) => !fit || (fit === "good" ? r.fit.employerSide.essential !== "does_not_meet" : true))
    .sort((a, b) => order[a.fit.employerSide.essential] - order[b.fit.employerSide.essential] || b.fit.candidateSide.alignedCount - a.fit.candidateSide.alignedCount);

  return (
    <>
      <FindWorkSubnav />
      <PageHeader
        eyebrow="Job search"
        title={beta ? "Open roles" : "Roles that fit both ways"}
        description={beta ? `Open roles on ${brand.name}.` : `Open roles on ${brand.name}, ranked by their requirements and your preferences.`}
      />
      {beta ? null : (
        <div className="mb-6">
          {premium ? (
            <Link href="/candidate/premium/discover" className="text-sm font-medium text-primary hover:underline">
              Advanced discovery
            </Link>
          ) : (
            <PremiumGate title="Advanced job filters" body="Premium adds pay, industry, skill, and saved-search filters. This list stays available without them." />
          )}
        </div>
      )}
      {!beta && recs.length ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-intelligence" aria-hidden /> Jobs that fit you
            </CardTitle>
            <CardDescription>Matched both ways: their requirements and your preferences.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {recs.map(({ job, orgName, fit: recommendation }) => {
              const h = fitHeadline(recommendation);
              return (
                <Link key={job.id} href={`/candidate/jobs/${job.id}`} className="rounded-lg border border-border p-4 transition-colors hover:border-primary/50 hover:bg-surface-subtle">
                  <p className="font-medium">{job.title}</p>
                  <p className="text-[13px] text-muted-foreground">
                    {orgName} · {job.location.label}
                  </p>
                  {job.salary ? <p className="mt-1 text-[13px]">{formatSalaryRange(job.salary)}</p> : null}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge tone={h.tone}>{h.label}</Badge>
                    <Badge tone="intelligence">
                      {recommendation.candidateSide.alignedCount}/{recommendation.candidateSide.dimensions.length} preferences
                    </Badge>
                  </div>
                </Link>
              );
            })}
          </CardContent>
        </Card>
      ) : null}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <form method="get" className="flex min-w-0 flex-1 flex-wrap items-center gap-2" role="search">
          <div className="relative min-w-48 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <label htmlFor="job-q" className="sr-only">
              Search jobs
            </label>
            <input
              id="job-q"
              name="q"
              defaultValue={q}
              placeholder="Search by title or industry"
              className="h-9 w-full rounded-md border border-border bg-surface pr-3 pl-8 text-sm focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-primary/30"
            />
          </div>
          <JobsLocationFilter defaultValue={location} />
          {fit ? <input type="hidden" name="fit" value={fit} /> : null}
          {/* Needed so Enter submits when both search and location fields are present. */}
          <button type="submit" className="h-9 shrink-0 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-ring">
            Search
          </button>
        </form>
        {beta ? null : (
          <UrlSelect
            param="fit"
            value={fit}
            label="Fit"
            options={[
              { value: "", label: "All jobs" },
              { value: "good", label: "Hide essential mismatches" },
            ]}
          />
        )}
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No jobs match your search" description="Try a different search or location." />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map(({ job, org, fit: f }) => {
            const h = fitHeadline(f);
            const related = relatedSkillLine(candidate.skills, job);
            return (
              <li key={job.id}>
                <Link href={`/candidate/jobs/${job.id}`} className="block h-full rounded-xl border border-border bg-surface p-5 transition-colors hover:border-primary/50">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{job.title}</p>
                      <p className="text-[13px] text-muted-foreground">{org.name}</p>
                    </div>
                    {applied.has(job.id) ? <Badge tone="positive">Applied</Badge> : null}
                  </div>
                  <p className="mt-2 flex items-center gap-1.5 text-[13px] text-muted-foreground">
                    <MapPin className="size-3.5" aria-hidden /> {job.location.label} · {ARRANGEMENT_LABELS[job.arrangement]} · {formatEmploymentTypes(job.employmentTypes)}
                  </p>
                  {job.salary ? (
                    <p className="mt-1 text-sm" data-testid="job-pay">
                      {formatSalaryRange(job.salary)}
                    </p>
                  ) : null}
                  {beta ? (
                    related ? (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Badge tone="neutral">{related}</Badge>
                      </div>
                    ) : null
                  ) : (
                    <>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Badge tone={h.tone}>{h.label}</Badge>
                        {related ? <Badge tone="neutral">{related}</Badge> : null}
                        <Badge tone="intelligence">
                          {f.candidateSide.alignedCount}/{f.candidateSide.dimensions.length} of your preferences
                        </Badge>
                      </div>
                      <p className="mt-2 line-clamp-2 text-[13px] text-muted-foreground">{f.candidateSide.summary}</p>
                    </>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function jobSearchText(job: Job): string {
  const required = job.requirements.flatMap((requirement) => (requirement.attribute === "skills" && requirement.spec.type === "multi_choice" ? requirement.spec.accepted : []));
  return `${job.title} ${job.industry} ${job.description} ${required.join(" ")} ${expandSkillTerms(required).join(" ")}`.toLowerCase();
}

function relatedSkillLine(skills: string[], job: Job): string | null {
  for (const requirement of job.requirements) {
    if (requirement.attribute !== "skills" || requirement.spec.type !== "multi_choice") continue;
    for (const accepted of requirement.spec.accepted) {
      const hit = matchedSkill(accepted, skills);
      if (hit?.related) return `${hit.skill} matches ${accepted}`;
    }
  }
  return null;
}

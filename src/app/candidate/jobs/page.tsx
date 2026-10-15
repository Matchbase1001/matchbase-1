import type { Metadata } from "next";
import Link from "next/link";
import { MapPin, Search } from "lucide-react";
import { fitHeadline } from "@/components/candidate/two-way-fit";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/url-filters";
import { ARRANGEMENT_LABELS, EMPLOYMENT_TYPE_LABELS } from "@/lib/domain/labels";
import { formatSalaryRange } from "@/lib/matching/units";
import { requireCandidate } from "@/server/auth/session";
import { brand } from "@/config/brand";
import { db } from "@/server/demo/store";
import { browsableJobs, jobFit } from "@/server/queries/candidate";

export const metadata: Metadata = { title: "Jobs" };

export default async function CandidateJobsPage({ searchParams }: PageProps<"/candidate/jobs">) {
  const { candidate } = await requireCandidate();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase() : "";
  const city = typeof sp.city === "string" ? sp.city : "";
  const fit = typeof sp.fit === "string" ? sp.fit : "";
  const state = db();
  const applied = new Set(state.applications.filter((a) => a.candidateId === candidate.id).map((a) => a.jobId));
  const all = browsableJobs(candidate);
  const cities = Array.from(new Set(all.map((j) => j.location.city))).sort();
  const order = { meets: 0, insufficient_info: 1, needs_review: 2, does_not_meet: 3 };
  const rows = all
    .filter((j) => !q || `${j.title} ${j.industry} ${j.description}`.toLowerCase().includes(q))
    .filter((j) => !city || j.location.city === city)
    .map((job) => ({ job, org: state.organisations.find((o) => o.id === job.orgId)!, fit: jobFit(candidate, job) }))
    .filter((r) => !fit || (fit === "good" ? r.fit.employerSide.essential !== "does_not_meet" : true))
    .sort((a, b) => order[a.fit.employerSide.essential] - order[b.fit.employerSide.essential] || b.fit.candidateSide.alignedCount - a.fit.candidateSide.alignedCount);

  return (
    <>
      <PageHeader title="Jobs" description={`Open roles from employers on ${brand.name}, sorted by two-way fit with your profile.`} />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <form className="relative min-w-60 flex-1 sm:max-w-sm" role="search">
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
          {city ? <input type="hidden" name="city" value={city} /> : null}
          {fit ? <input type="hidden" name="fit" value={fit} /> : null}
        </form>
        <UrlSelect param="city" value={city} label="City" options={[{ value: "", label: "All locations" }, ...cities.map((c) => ({ value: c, label: c }))]} />
        <UrlSelect
          param="fit"
          value={fit}
          label="Fit"
          options={[
            { value: "", label: "All jobs" },
            { value: "good", label: "Hide essential mismatches" },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No jobs match your search" description="Try a different search or location." />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map(({ job, org, fit: f }) => {
            const h = fitHeadline(f);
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
                    <MapPin className="size-3.5" aria-hidden /> {job.location.label} · {ARRANGEMENT_LABELS[job.arrangement]} · {EMPLOYMENT_TYPE_LABELS[job.employmentType]}
                  </p>
                  {job.salary ? (
                    <p className="mt-1 text-sm" data-testid="job-pay">
                      {formatSalaryRange(job.salary)}
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Badge tone={h.tone}>{h.label}</Badge>
                    <Badge tone="intelligence">
                      {f.candidateSide.alignedCount}/{f.candidateSide.dimensions.length} of your preferences
                    </Badge>
                  </div>
                  <p className="mt-2 line-clamp-2 text-[13px] text-muted-foreground">{f.candidateSide.summary}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

import { isLiveData, LiveUnavailable } from "@/components/shell/live-unavailable";
import type { Metadata } from "next";
import Link from "next/link";
import { DiscoverTools, SignalButtons } from "@/components/premium/premium-actions";
import { PremiumGate } from "@/components/premium/premium-gate";
import { explainRecommendation, matchesPremiumPrefs } from "@/lib/premium/discover";
import { scorePremiumMatch } from "@/lib/premium/match-score";
import type { PremiumSearchPrefs } from "@/lib/premium/types";
import { requireCandidate } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { browsableJobs } from "@/server/queries/candidate";
import { hasPremium } from "@/server/premium/access";
import { listSearches, listSignals } from "@/server/premium/store";

export const metadata: Metadata = { title: "Advanced discovery" };

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (isLiveData()) return <LiveUnavailable feature="Advanced discovery" backHref="/candidate/jobs" backLabel="Go back" />;
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id)))
    return <PremiumGate title="Advanced job discovery" body="Filter by pay, industry, arrangement, and how recently a job was posted, then save that search. Ordinary job search stays free." />;
  const sp = await searchParams;
  const prefs: PremiumSearchPrefs = {
    query: sp.q,
    industry: sp.industry,
    title: sp.title,
    location: sp.location,
    arrangement: sp.arrangement,
    employmentType: sp.type,
    skill: sp.skill,
    minSalary: sp.min ? Number(sp.min) : undefined,
    postedWithinDays: sp.days ? Number(sp.days) : undefined,
  };
  const signals = await listSignals(candidate.id);
  const dismissed = new Set(signals.filter((row) => row.kind === "dismissed").map((row) => row.jobId));
  const saved = new Set(signals.filter((row) => row.kind === "saved").map((row) => row.jobId));
  const rows = browsableJobs(candidate)
    .filter((job) => matchesPremiumPrefs(job, prefs) && !dismissed.has(job.id))
    .map((job) => ({ job, score: scorePremiumMatch(candidate, job), org: db().organisations.find((item) => item.id === job.orgId)?.name ?? "" }))
    .sort((a, b) => (b.score.percent ?? -1) - (a.score.percent ?? -1) || Number(saved.has(b.job.id)) - Number(saved.has(a.job.id)));
  const searches = await listSearches(candidate.id);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Advanced discovery</h1>
      <form className="grid gap-2 sm:grid-cols-3" action="/candidate/premium/discover">
        <input name="q" defaultValue={prefs.query} placeholder="Keywords" className="h-9 rounded-md border border-border px-3 text-sm" />
        <input name="title" defaultValue={prefs.title} placeholder="Job title" className="h-9 rounded-md border border-border px-3 text-sm" />
        <input name="industry" defaultValue={prefs.industry} placeholder="Industry" className="h-9 rounded-md border border-border px-3 text-sm" />
        <input name="location" defaultValue={prefs.location} placeholder="Location" className="h-9 rounded-md border border-border px-3 text-sm" />
        <input name="min" defaultValue={prefs.minSalary?.toString()} placeholder="Minimum annual pay" className="h-9 rounded-md border border-border px-3 text-sm" />
        <input name="skill" defaultValue={prefs.skill} placeholder="Skill" className="h-9 rounded-md border border-border px-3 text-sm" />
        <button className="h-9 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground" type="submit">
          Filter
        </button>
      </form>
      <DiscoverTools prefs={prefs} />
      {searches.length ? <p className="text-sm text-muted-foreground">Saved: {searches.map((item) => item.name).join(", ")}</p> : null}
      <ul className="space-y-3">
        {rows.slice(0, 20).map(({ job, score, org }) => (
          <li key={job.id} className="rounded-lg border border-border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <Link href={`/candidate/premium/match/${job.id}`} className="font-medium text-primary">
                  {job.title}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {org} · {job.location.label}
                </p>
                <p className="mt-1 text-sm">{explainRecommendation(candidate, job, signals)}</p>
              </div>
              <p className="text-sm font-semibold">{score.percent === null ? "Not enough to score" : `${score.percent}% match`}</p>
            </div>
            <div className="mt-2">
              <SignalButtons jobId={job.id} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

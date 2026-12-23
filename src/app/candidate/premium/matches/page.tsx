import type { Metadata } from "next";
import Link from "next/link";
import { PremiumGate } from "@/components/premium/premium-gate";
import { publicApplicationPath } from "@/lib/jobs/public-link";
import { profileReadyForSkillsetMatch, rankSkillsetMatches } from "@/lib/premium/skillset-matches";
import { requireCandidate } from "@/server/auth/session";
import { isBetaMode } from "@/server/beta/mode";
import { listBrowsableJobs } from "@/server/queries/candidate";
import { hasPremium } from "@/server/premium/access";

export const metadata: Metadata = { title: "Jobs that match your skillset" };

export default async function SkillsetMatchesPage() {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) {
    return <PremiumGate title="Jobs that match your skillset" body="Premium looks at your skills, employment history, and experience, then targets jobs that match them. Ordinary Find work stays free." />;
  }
  const ready = profileReadyForSkillsetMatch(candidate);
  if (!ready.ready) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Jobs that match your skillset</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Add your {ready.missing.join(", ")} on your profile before Premium can target matching jobs. Matches are not invented from an empty profile.</p>
        <Link href="/candidate/profile" className="text-sm font-medium text-primary hover:underline">Open your profile</Link>
      </div>
    );
  }
  const beta = await isBetaMode();
  const rows = rankSkillsetMatches(candidate, await listBrowsableJobs(candidate)).slice(0, 20);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Jobs that match your skillset</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">These jobs are ranked from your skills, employment history, and experience. The percentage comes from your profile and the job. It is not a promise of an interview.</p>
      </div>
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map(({ job, orgName, score, reasons, gaps }) => (
            <li key={job.id} className="rounded-lg border border-border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link href={beta ? publicApplicationPath(job.slug) : `/candidate/jobs/${job.id}`} className="font-medium text-primary">{job.title}</Link>
                  <p className="text-sm text-muted-foreground">{orgName} · {job.location.label}</p>
                </div>
                <p className="text-sm font-semibold">{score.percent}% match</p>
              </div>
              {reasons.length ? (
                <ul className="mt-3 space-y-1 text-sm">
                  {reasons.map((reason) => <li key={reason}>{reason}</li>)}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">This job scored from the overlapping skills and experience on your profile.</p>
              )}
              {gaps.length ? <p className="mt-2 text-sm text-muted-foreground">Gap: {gaps[0]}</p> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No open jobs could be scored against your current skills and experience.</p>
      )}
    </div>
  );
}

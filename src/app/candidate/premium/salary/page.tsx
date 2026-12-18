import { isLiveData, LiveUnavailable } from "@/components/shell/live-unavailable";
import type { Metadata } from "next";
import Link from "next/link";
import { PremiumGate } from "@/components/premium/premium-gate";
import { formatMoney, toAnnual } from "@/lib/matching/units";
import { requireCandidate } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { browsableJobs } from "@/server/queries/candidate";
import { hasPremium } from "@/server/premium/access";

export const metadata: Metadata = { title: "Salary comparison" };

export default async function SalaryPage() {
  if (isLiveData()) return <LiveUnavailable feature="Salary insights" backHref="/candidate/dashboard" backLabel="Go back" />;
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id)))
    return (
      <PremiumGate title="Salary comparison" body="Compare your saved pay expectation with pay the employer published on a job. There is no separate market dataset, so no percentile is shown." />
    );
  const expectation = candidate.preferences.salary;
  const rows = browsableJobs(candidate)
    .filter((job) => job.salary)
    .slice(0, 12);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Published pay</h1>
      <p className="max-w-2xl text-sm text-muted-foreground">
        Source: the pay range saved on each job by the employer. This is not a market survey, it is not dated beyond the job record, and it is not an offer.
      </p>
      <p className="text-sm">{expectation ? `Your expectation: ${formatMoney(expectation)}.` : "You have not saved a pay expectation, so jobs cannot be compared with one."}</p>
      <ul className="space-y-2">
        {rows.map((job) => {
          const org = db().organisations.find((item) => item.id === job.orgId)?.name ?? "Employer";
          const salary = job.salary!;
          let note = "Your expectation is missing or uses another currency, so no comparison is made.";
          if (expectation && expectation.currency === salary.currency) {
            const hours = job.weeklyHours ? (job.weeklyHours.min + job.weeklyHours.max) / 2 : 38;
            const offered = toAnnual(salary.max, salary.period, hours);
            const want = toAnnual(expectation.amount, expectation.period, hours);
            note = offered >= want ? "The published maximum meets your expectation." : "The published maximum is below your expectation.";
          }
          return (
            <li key={job.id} className="rounded-lg border border-border p-3 text-sm">
              <Link href={`/candidate/jobs/${job.id}`} className="font-medium text-primary">
                {job.title}
              </Link>
              <p className="text-muted-foreground">
                {org} · {job.location.city} · {formatMoney({ amount: salary.min, currency: salary.currency, period: salary.period })} –{" "}
                {formatMoney({ amount: salary.max, currency: salary.currency, period: salary.period })}
              </p>
              <p>{note}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

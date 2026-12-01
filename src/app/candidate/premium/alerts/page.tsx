import type { Metadata } from "next";
import { AlertEditor, AlertPauseButton, RunAlertsButton } from "@/components/premium/premium-actions";
import { PremiumGate } from "@/components/premium/premium-gate";
import type { PremiumSearchPrefs } from "@/lib/premium/types";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";
import { listAlerts } from "@/server/premium/store";

export const metadata: Metadata = { title: "Job alerts" };

export default async function AlertsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) return <PremiumGate title="Personal job alerts" body="Get notified about published jobs that match the industry, title, location, and pay you set. These are not shift or roster alerts." />;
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
  };
  const alerts = await listAlerts(candidate.id);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Job alerts</h1>
      <p className="max-w-2xl text-sm text-muted-foreground">An alert watches open jobs. It does not watch shifts, rosters, or Teams availability. A job you have dismissed is not sent again.</p>
      <AlertEditor prefs={prefs} />
      <RunAlertsButton />
      <ul className="space-y-3">
        {alerts.map((alert) => (
          <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
            <div>
              <p className="font-medium">{alert.name}</p>
              <p className="text-muted-foreground">{alert.frequency} · {alert.paused ? "Paused" : "On"} · {alert.notifiedJobIds.length} sent</p>
            </div>
            <AlertPauseButton id={alert.id} paused={alert.paused} />
          </li>
        ))}
      </ul>
    </div>
  );
}

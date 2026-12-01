import type { Metadata } from "next";
import Link from "next/link";
import { CareerForm } from "@/components/premium/premium-actions";
import { PremiumGate } from "@/components/premium/premium-gate";
import { careerPathways } from "@/lib/premium/career-paths";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";
import { careerGoalFor } from "@/server/premium/store";

export const metadata: Metadata = { title: "Career pathways" };

export default async function CareerPage() {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) return <PremiumGate title="Career pathways" body="See next titles only when your saved roles match a documented map. No course provider is suggested." />;
  const goal = await careerGoalFor(candidate.id);
  const path = careerPathways(candidate, goal?.targetTitle);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Career pathways</h1>
      <p className="max-w-2xl text-sm text-muted-foreground">{path.basis}</p>
      <CareerForm initialTitle={goal?.targetTitle ?? ""} initialNotes={goal?.notes ?? ""} />
      <p className="text-sm"><Link href="/candidate/premium/salary" className="font-medium text-primary hover:underline">Compare published pay</Link></p>
      {path.steps.length ? (
        <ol className="space-y-3">
          {path.steps.map((step) => (
            <li key={step.title} className="rounded-lg border border-border p-4">
              <p className="font-medium">{step.title}</p>
              <p className="mt-1 text-sm text-muted-foreground">{step.why}</p>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-muted-foreground">Add the roles you have actually done on your profile. A pathway is not invented from a job title alone.</p>}
    </div>
  );
}

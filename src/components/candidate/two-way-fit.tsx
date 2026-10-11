import { ArrowLeftRight } from "lucide-react";
import type { CriterionStatus } from "@/lib/domain/types";
import type { PreferenceStatus } from "@/lib/matching/two-way";
import { CriterionIcon } from "@/components/matching/status";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CANDIDATE_CRITERION_TEXT, type JobFit } from "@/server/queries/candidate";

const PREF_TO_STATUS: Record<PreferenceStatus, CriterionStatus> = { aligned: "met", partial: "partial", misaligned: "not_met", unknown: "unknown" };

export function fitHeadline(fit: JobFit): { label: string; tone: "positive" | "warning" | "neutral" } {
  const e = fit.employerSide.essential;
  if (e === "meets") return { label: "You meet the essentials", tone: "positive" };
  if (e === "insufficient_info") return { label: "A few details to confirm", tone: "warning" };
  if (e === "needs_review") return { label: "Employer will review", tone: "neutral" };
  return { label: "Some essentials don't match your profile", tone: "neutral" };
}

/** Both sides of the match, shown to the candidate. Never a single opaque score. */
export function TwoWayFit({ fit }: { fit: JobFit }) {
  const head = fitHeadline(fit);
  const criteria = fit.employerSide.criteria;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ArrowLeftRight className="size-4 text-intelligence" aria-hidden /> Two-way fit
        </CardTitle>
        <CardDescription>Based on your saved profile. Every application is reviewed by a person at the employer.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        <section>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">What the employer needs</h3>
            <Badge tone={head.tone}>{head.label}</Badge>
          </div>
          <ul className="space-y-2">
            {criteria.map((c) => (
              <li key={c.requirementId} className="flex gap-2 text-sm">
                <CriterionIcon status={c.status} className="mt-0.5" />
                <span>
                  {c.label}
                  {c.kind === "essential" ? <span className="ml-1.5 text-[11px] font-medium text-muted-foreground uppercase">Essential</span> : null}
                  <span className="block text-xs text-muted-foreground">{c.missing[0] ? `You'll be asked: “${c.missing[0].question}”` : CANDIDATE_CRITERION_TEXT[c.status]}</span>
                </span>
              </li>
            ))}
            {criteria.length === 0 ? <li className="text-sm text-muted-foreground">No specific requirements listed.</li> : null}
          </ul>
        </section>
        <section>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">What you&apos;re looking for</h3>
            <Badge tone="intelligence">
              {fit.candidateSide.alignedCount} of {fit.candidateSide.dimensions.length} aligned
            </Badge>
          </div>
          <ul className="space-y-2">
            {fit.candidateSide.dimensions.map((d) => (
              <li key={d.key} className="flex gap-2 text-sm">
                <CriterionIcon status={PREF_TO_STATUS[d.status]} className="mt-0.5" />
                <span>
                  {d.label}
                  <span className="block text-xs text-muted-foreground">{d.explanation}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </CardContent>
    </Card>
  );
}

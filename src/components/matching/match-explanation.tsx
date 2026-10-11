import { Sparkles, HelpCircle, Scale } from "lucide-react";
import type { MatchResult } from "@/lib/domain/types";
import { CRITERION_STATUS_LABELS } from "@/lib/domain/labels";
import { CriterionIcon, EssentialBadge, EvidenceBadge, ScoreMeter } from "./status";
import { cn } from "@/lib/utils";

/**
 * Transparent breakdown of a match: every criterion, its status, the evidence
 * behind it, and what is missing. No hidden factors.
 */
export function MatchExplanation({ result, showSummary = true }: { result: MatchResult; showSummary?: boolean }) {
  const essential = result.criteria.filter((c) => c.kind === "essential");
  const preferred = result.criteria.filter((c) => c.kind === "preferred");
  const totalWeight = preferred.reduce((s, c) => s + c.weight, 0) || 1;
  return (
    <div className="flex flex-col gap-5">
      {showSummary ? (
        <div className="rounded-lg border border-intelligence/25 bg-intelligence-soft/60 p-4">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Sparkles aria-hidden className="size-4 text-intelligence" />
            <span className="text-sm font-semibold text-intelligence-text">Matching summary</span>
            <EssentialBadge outcome={result.essential} />
          </div>
          <p className="text-sm leading-relaxed text-foreground">{result.summary}</p>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Deterministic rules engine · requirements v{result.requirementsVersion} · Recommendation only — a person makes every hiring decision.
          </p>
        </div>
      ) : null}

      <section aria-labelledby="ess-h">
        <h4 id="ess-h" className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Essential requirements
        </h4>
        {essential.length === 0 ? (
          <p className="text-sm text-muted-foreground">No essential requirements configured.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {essential.map((c) => (
              <li key={c.requirementId} className="flex gap-3 px-3 py-2.5">
                <CriterionIcon status={c.status} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{c.label}</span>
                    <span className="text-xs text-muted-foreground">{CRITERION_STATUS_LABELS[c.status]}</span>
                  </div>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">{c.explanation}</p>
                  {c.evidence ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <EvidenceBadge source={c.evidence.source} />
                      <span className="truncate">{c.evidence.detail}</span>
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="pref-h">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h4 id="pref-h" className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Preferred criteria · score breakdown
          </h4>
          <ScoreMeter score={result.preferenceScore} coverage={result.preferenceCoverage} />
        </div>
        {preferred.length === 0 ? (
          <p className="text-sm text-muted-foreground">No preferred criteria configured.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {preferred.map((c) => {
              const share = Math.round((c.weight / totalWeight) * 100);
              const earned = c.status === "unknown" ? 0 : Math.round(c.score * share);
              return (
                <li key={c.requirementId} className="flex gap-3 px-3 py-2.5">
                  <CriterionIcon status={c.status} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium">{c.label}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        <span className="font-semibold text-intelligence-text">{earned}</span> / {share} pts
                      </span>
                    </div>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">{c.explanation}</p>
                    {c.evidence ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <EvidenceBadge source={c.evidence.source} />
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {result.missing.length > 0 || result.compromises.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {result.missing.length > 0 ? (
            <div className="rounded-lg border border-warning-fg/25 bg-warning-bg/50 p-3">
              <p className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-warning-fg">
                <HelpCircle aria-hidden className="size-4" /> Missing information
              </p>
              <ul className="space-y-1.5 text-[13px]">
                {result.missing.map((m, i) => (
                  <li key={i}>“{m.question}”</li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.compromises.length > 0 ? (
            <div className={cn("rounded-lg border border-border bg-surface-subtle p-3")}>
              <p className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold">
                <Scale aria-hidden className="size-4 text-muted-foreground" /> Potential compromises
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[13px] text-muted-foreground">
                {result.compromises.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

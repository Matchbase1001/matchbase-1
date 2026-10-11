import { CircleCheck, CircleAlert, CircleX, CircleDashed, Eye, ShieldCheck, FileCheck2, UserCheck, MessageSquareReply, FileSearch, BadgeCheck, CircleMinus } from "lucide-react";
import type { CriterionStatus, EssentialOutcome, EvidenceSource, PipelineStage } from "@/lib/domain/types";
import { CRITERION_STATUS_LABELS, ESSENTIAL_LABELS, STAGE_LABELS } from "@/lib/domain/labels";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Freshness } from "@/lib/domain/freshness";

export function EssentialBadge({ outcome, className }: { outcome: EssentialOutcome; className?: string }) {
  const map = {
    meets: { tone: "positive", Icon: CircleCheck },
    does_not_meet: { tone: "danger", Icon: CircleX },
    insufficient_info: { tone: "warning", Icon: CircleDashed },
    needs_review: { tone: "primary", Icon: Eye },
  } as const;
  const { tone, Icon } = map[outcome];
  return (
    <Badge tone={tone} className={className}>
      <Icon aria-hidden />
      {ESSENTIAL_LABELS[outcome]}
    </Badge>
  );
}

const STAGE_TONES: Record<PipelineStage, "neutral" | "primary" | "warning" | "intelligence" | "positive" | "danger" | "navy"> = {
  applied: "neutral",
  screening: "neutral",
  clarification: "warning",
  ready_for_review: "primary",
  shortlisted: "intelligence",
  interview: "primary",
  offer: "positive",
  hired: "positive",
  closed: "neutral",
};

export function StageBadge({ stage }: { stage: PipelineStage }) {
  return <Badge tone={STAGE_TONES[stage]}>{STAGE_LABELS[stage]}</Badge>;
}

export function CriterionIcon({ status, className }: { status: CriterionStatus; className?: string }) {
  const map = {
    met: { Icon: CircleCheck, cls: "text-positive-fg" },
    partial: { Icon: CircleMinus, cls: "text-warning-fg" },
    not_met: { Icon: CircleX, cls: "text-danger-fg" },
    unknown: { Icon: CircleDashed, cls: "text-warning-fg" },
    needs_review: { Icon: CircleAlert, cls: "text-primary" },
  } as const;
  const { Icon, cls } = map[status];
  return <Icon aria-label={CRITERION_STATUS_LABELS[status]} className={cn("size-4 shrink-0", cls, className)} />;
}

/** Teal = intelligence. Shows the explainable preference score and how much of it is backed by known information. */
export function ScoreMeter({ score, coverage, compact }: { score: number | null; coverage?: number; compact?: boolean }) {
  if (score === null) return <span className="text-xs text-muted-foreground">No preferred criteria</span>;
  return (
    <div className={cn("flex items-center gap-2", compact ? "min-w-24" : "min-w-32")}>
      <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-bg" role="meter" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100} aria-label="Preference alignment">
        <div className="absolute inset-y-0 left-0 rounded-full bg-intelligence" style={{ width: `${score}%` }} />
      </div>
      <span className="w-8 text-right text-xs font-semibold text-intelligence-text tabular-nums">{score}</span>
      {coverage !== undefined && coverage < 1 && !compact ? (
        <span className="text-[11px] text-muted-foreground" title="Share of preferred criteria backed by known information">
          {Math.round(coverage * 100)}% known
        </span>
      ) : null}
    </div>
  );
}

const EVIDENCE: Record<EvidenceSource, { label: string; Icon: typeof ShieldCheck; tone: "neutral" | "primary" | "intelligence" | "positive" }> = {
  self_reported: { label: "Self-reported", Icon: UserCheck, tone: "neutral" },
  resume_extracted: { label: "From resume", Icon: FileSearch, tone: "neutral" },
  clarification: { label: "Confirmed by candidate", Icon: MessageSquareReply, tone: "primary" },
  evidence_uploaded: { label: "Evidence uploaded", Icon: FileCheck2, tone: "intelligence" },
  employer_confirmed: { label: "Employer confirmed", Icon: BadgeCheck, tone: "positive" },
  verified: { label: "Independently verified", Icon: ShieldCheck, tone: "positive" },
};

export function EvidenceBadge({ source }: { source: EvidenceSource }) {
  const { label, Icon, tone } = EVIDENCE[source];
  return (
    <Badge tone={tone}>
      <Icon aria-hidden />
      {label}
    </Badge>
  );
}

export function FreshnessBadge({ status, label }: { status: Freshness; label: string }) {
  return (
    <Badge tone={status === "fresh" ? "positive" : status === "ageing" ? "neutral" : "warning"} title={label}>
      {status === "stale" ? <CircleAlert aria-hidden /> : null}
      {label}
    </Badge>
  );
}

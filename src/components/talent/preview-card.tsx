import Link from "next/link";
import { CalendarDays, GraduationCap, MapPin } from "lucide-react";
import type { CandidatePreview } from "@/server/queries/marketplace";
import { SEARCH_STATUS_LABELS } from "@/lib/domain/labels";
import { EssentialBadge, FreshnessBadge, ScoreMeter } from "@/components/matching/status";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/misc";

export function PreviewCard({
  p,
  actions,
  href,
}: {
  p: CandidatePreview;
  actions?: React.ReactNode;
  /** Preserve filters / vacancy / list position when opening the full preview. */
  href?: string;
}) {
  const link = href ?? `/employer/talent-pool/${p.id}`;
  return (
    <article className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-xs">
      <div className="flex items-start gap-3">
        <Avatar name={p.headline || "Candidate"} tone="intelligence" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={link} className="text-sm font-semibold hover:text-primary hover:underline">
              {p.alias}
            </Link>
            {p.rank !== undefined ? (
              <span className="text-[11px] font-medium text-muted-foreground tabular-nums" title="Position in vacancy ranking">
                #{p.rank}
              </span>
            ) : null}
            {p.promoted ? (
              <Badge tone="intelligence" title="Paid priority only among equal preference scores">
                Promoted within score
              </Badge>
            ) : null}
          </div>
          <p className="text-[13px] text-foreground">{p.headline}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3" aria-hidden /> {p.city}
            </span>
            <span>{p.yearsExperience} yrs experience</span>
            <span>{SEARCH_STATUS_LABELS[p.searchStatus]}</span>
          </p>
        </div>
      </div>
      {p.match ? (
        <div className="flex flex-wrap items-center gap-2">
          <EssentialBadge outcome={p.match.essential} />
          <ScoreMeter score={p.match.preferenceScore} coverage={p.match.preferenceCoverage} compact />
          {p.match.hoursFit.status !== "unknown" ? (
            <Badge tone={p.match.hoursFit.status === "aligned" ? "positive" : p.match.hoursFit.status === "partial" ? "warning" : "neutral"} title={p.match.hoursFit.explanation}>
              Hours {p.match.hoursFit.status}
            </Badge>
          ) : null}
          {p.match.missingCount > 0 ? (
            <span className="text-[11px] text-muted-foreground">{p.match.missingCount} unconfirmed</span>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1">
        {p.skills.slice(0, 6).map((s) => (
          <Badge key={s} tone="outline">
            {s}
          </Badge>
        ))}
        {p.skills.length > 6 ? <Badge tone="neutral">+{p.skills.length - 6}</Badge> : null}
      </div>
      {p.qualifications.length ? (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <GraduationCap className="mt-px size-3.5 shrink-0" aria-hidden /> {p.qualifications.join(", ")}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <CalendarDays className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{p.availabilitySummary}</span>
        <FreshnessBadge status={p.availabilityFreshness.status} label={p.availabilityFreshness.label} />
      </div>
      {actions ? <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3">{actions}</div> : null}
    </article>
  );
}

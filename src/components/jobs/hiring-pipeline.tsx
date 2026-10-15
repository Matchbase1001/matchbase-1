import Link from "next/link";
import { ArrowRight, CalendarClock, CircleCheck, Clock, Flag, MessageSquareReply, UserPlus } from "lucide-react";
import type { PipelineStage } from "@/lib/domain/types";
import { STAGE_LABELS } from "@/lib/domain/labels";
import { cn, formatNumber } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface AttentionItem {
  key: "marked" | "answered" | "overdue" | "interviews" | "new";
  count: number;
  label: string;
  href: string;
}

const ICONS = { marked: Flag, answered: MessageSquareReply, overdue: Clock, interviews: CalendarClock, new: UserPlus } as const;

/** Where every applicant sits in the hiring process, and what needs someone's attention. */
export function HiringPipelineCard({
  jobId,
  stages,
  counts,
  attention,
  positions,
  hired,
  closesIn,
}: {
  jobId: string;
  stages: readonly PipelineStage[];
  counts: Record<PipelineStage, number>;
  attention: AttentionItem[];
  positions: number;
  hired: number;
  /** Days until the advertised closing date, if there is one and it hasn't passed. */
  closesIn?: number;
}) {
  const base = `/employer/jobs/${jobId}/applications`;
  const due = attention.filter((a) => a.count > 0);
  return (
    <Card data-testid="hiring-pipeline">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Hiring progress</CardTitle>
          <CardDescription>
            {formatNumber(hired)} of {formatNumber(positions)} position{positions === 1 ? "" : "s"} filled
            {closesIn !== undefined ? ` · applications close ${closesIn === 0 ? "today" : `in ${closesIn} day${closesIn === 1 ? "" : "s"}`}` : ""}. Select a stage to see who&apos;s in it.
          </CardDescription>
        </div>
        <Link href={base} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline">
          All applications <ArrowRight className="size-4" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent className="space-y-5">
        <ol className="grid grid-cols-3 gap-2 sm:grid-cols-5 xl:grid-cols-9">
          {stages.map((s) => (
            <li key={s}>
              <Link
                href={`${base}?stage=${s}`}
                className={cn(
                  "flex h-full flex-col justify-between rounded-lg border px-3 py-2.5 transition-colors hover:border-border-strong",
                  counts[s] ? "border-border bg-surface-subtle" : "border-dashed border-border bg-surface",
                )}
              >
                <span className="text-xs leading-tight font-medium text-muted-foreground">{STAGE_LABELS[s]}</span>
                <span className={cn("mt-1 text-xl font-semibold tabular-nums", counts[s] ? "text-navy dark:text-foreground" : "text-muted-foreground")}>{formatNumber(counts[s])}</span>
              </Link>
            </li>
          ))}
        </ol>

        <div>
          <p className="mb-2 text-[13px] font-medium">Needs your attention</p>
          {due.length === 0 ? (
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <CircleCheck className="size-4 text-positive-fg" aria-hidden /> Nothing waiting on your team right now.
            </p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {due.map((a) => {
                const Icon = ICONS[a.key];
                return (
                  <li key={a.key}>
                    <Link href={a.href} className="flex items-center gap-2.5 rounded-lg border border-border px-3 py-2 text-[13px] hover:border-border-strong hover:bg-surface-subtle">
                      <Icon className="size-4 shrink-0 text-primary" aria-hidden />
                      <span className="font-semibold tabular-nums">{formatNumber(a.count)}</span>
                      <span className="text-muted-foreground">{a.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

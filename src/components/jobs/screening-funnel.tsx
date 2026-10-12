import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ScreeningFunnel } from "@/lib/matching/screen";
import { formatNumber } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function Step({ label, value, detail, href }: { label: string; value: number; detail: string; href?: string }) {
  const body = (
    <>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-navy tabular-nums dark:text-foreground">{formatNumber(value)}</p>
      <p className="mt-1 text-xs leading-snug text-muted-foreground">{detail}</p>
    </>
  );
  const cls = "min-w-0 flex-1 rounded-lg border border-border bg-surface-subtle px-3 py-3";
  return href ? (
    <Link href={href} className={`${cls} hover:border-border-strong`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function ScreeningFunnelCard({ funnel, jobId }: { funnel: ScreeningFunnel; jobId: string }) {
  const readyHref = `/employer/jobs/${jobId}/applications?pool=ready`;
  const eligibilityDetail = funnel.eligibilityChecked
    ? `${formatNumber(funnel.ineligible)} failed work rights or availability · ${formatNumber(funnel.eligibilityPending)} still missing that information`
    : "This role has no essential work-rights or availability requirement, so this step keeps everyone.";
  const fitDetail = `${formatNumber(funnel.roleFitGap)} missed another essential · ${formatNumber(funnel.matchPending)} still need a detail confirmed`;
  const shortlistDetail =
    funnel.beyondShortlist > 0
      ? `Top ${formatNumber(funnel.limit)} of ${formatNumber(funnel.readyPool)} who fit. ${formatNumber(funnel.beyondShortlist)} more stay ranked below the illustrative cap.`
      : `Everyone who fits, up to ${formatNumber(funnel.limit)}. The hiring team makes the final decision.`;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Screening funnel</CardTitle>
          <CardDescription>
            Duplicates come out first, then work rights and availability, then skills, experience and role fit. Scores and explanations stay visible. This shortlist is illustrative — it does not hire or reject anyone.
          </CardDescription>
        </div>
        <Link href={readyHref} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline">
          Open shortlist <ArrowRight className="size-4" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col gap-2 lg:flex-row lg:items-stretch">
          <li className="contents">
            <Step label="1 · Applicants" value={funnel.received} detail="Every application received for this role, including rows skipped as duplicates on import." />
          </li>
          <li className="contents">
            <Step label="2 · Duplicates removed" value={funnel.unique} detail={`${formatNumber(funnel.duplicatesRemoved)} duplicate ${funnel.duplicatesRemoved === 1 ? "application" : "applications"} set aside. The latest one is kept.`} />
          </li>
          <li className="contents">
            <Step label="3 · Eligible" value={funnel.eligible} detail={eligibilityDetail} />
          </li>
          <li className="contents">
            <Step label="4 · Role fit" value={funnel.roleFit} detail={fitDetail} />
          </li>
          <li className="contents">
            <Step label="5 · Interview-ready" value={funnel.interviewReady} detail={shortlistDetail} href={readyHref} />
          </li>
        </ol>
      </CardContent>
    </Card>
  );
}

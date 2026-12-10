import Link from "next/link";
import { XeroPanel, XeroPrimaryButton } from "@/components/payroll/payroll-chrome";
import { formatHours } from "@/lib/payroll/display";

/** Xero's two moves: approve this period, then add the pay run. */
export function PayrollFlowBanner({
  pendingInPeriod,
  pendingOutside,
  readyCount,
  readyHours,
  periodLabel,
  payDateLabel,
  usingWeeklyFallback,
  reviewHref,
  addHref,
  settingsHref = "/employer/payroll/settings",
}: {
  pendingInPeriod: number;
  pendingOutside: number;
  readyCount: number;
  readyHours: number;
  periodLabel?: string;
  payDateLabel?: string;
  /** False when dates come from a Monday–Sunday week because no pay frequency is saved. */
  usingWeeklyFallback?: boolean;
  reviewHref: string;
  addHref?: string;
  settingsHref?: string;
}) {
  return (
    <XeroPanel className="mb-4">
      <div className="grid md:grid-cols-2 md:divide-x md:divide-[#dfe1e6] dark:md:divide-border">
        <section className="px-5 py-4">
          <p className="text-[12px] font-medium tracking-wide text-[#6b7785] uppercase">1. Approve timesheets</p>
          <p className="mt-1 text-[22px] leading-none font-semibold text-[#172b4d] tabular-nums dark:text-foreground">
            {pendingInPeriod}
            <span className="ml-2 text-[14px] font-medium text-[#6b7785]">pending this period</span>
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-[#42526e] dark:text-muted-foreground">
            Open a week, Monday to Sunday, correct the hours if you need to, then approve the whole week.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {pendingInPeriod > 0 ? (
              <XeroPrimaryButton href={reviewHref}>Review pending</XeroPrimaryButton>
            ) : (
              <p className="text-[13px] font-medium text-[#172b4d] dark:text-foreground">Nothing in this period is waiting.</p>
            )}
            {pendingOutside > 0 ? (
              <Link href="/employer/payroll/timesheets?status=pending" className="text-[13px] font-medium text-[#0052cc] hover:underline dark:text-primary">
                {pendingOutside} more outside this period
              </Link>
            ) : null}
          </div>
        </section>
        <section className="px-5 py-4">
          <p className="text-[12px] font-medium tracking-wide text-[#6b7785] uppercase">2. Add pay run</p>
          {periodLabel && payDateLabel ? (
            <>
              <p className="mt-1 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">{periodLabel}</p>
              <p className="mt-1 text-[13px] text-[#42526e] dark:text-muted-foreground">
                Payday {payDateLabel}
                {" · "}
                {readyCount > 0
                  ? `${readyCount} approved timesheet${readyCount === 1 ? "" : "s"} · ${formatHours(readyHours)} ready`
                  : "No approved hourly hours are waiting in this period"}
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-[#42526e] dark:text-muted-foreground">
                Approved hours in these dates go onto the draft payslips. Pending and returned hours stay out. Adding a pay run does not pay anyone.
                {usingWeeklyFallback
                  ? " No pay frequency is saved yet, so this week runs Monday to Sunday and pays the following Friday."
                  : ""}
              </p>
              {addHref ? (
                <div className="mt-3">
                  <XeroPrimaryButton href={addHref}>{readyCount > 0 ? "Add pay run" : "Add pay run anyway"}</XeroPrimaryButton>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <p className="mt-1 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">No pay frequency yet</p>
              <p className="mt-2 text-[13px] leading-relaxed text-[#42526e] dark:text-muted-foreground">
                Set a weekly, fortnightly, or monthly pay frequency. The pay run then uses that calendar instead of blank dates.
              </p>
              <div className="mt-3">
                <XeroPrimaryButton href={settingsHref}>Payroll settings</XeroPrimaryButton>
              </div>
            </>
          )}
        </section>
      </div>
    </XeroPanel>
  );
}

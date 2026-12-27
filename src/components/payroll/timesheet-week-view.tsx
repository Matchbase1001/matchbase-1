"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Info, Plus, Trash2 } from "lucide-react";
import { Avatar } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import {
  EARNINGS_RATES,
  formatDurationTotal,
  weekRangeHeading,
  weekTitle,
  type WeekGrid,
} from "@/lib/payroll/timesheet-week";
import { XeroStatusPill } from "@/components/payroll/payroll-chrome";
import { saveWeeklyTimesheet } from "@/server/actions/workforce";
import { payableFromWorkedMinutes } from "@/lib/workforce/award-breaks";
import { breakPolicyNote, resolveWorkplaceIndustry, workplaceIndustryById } from "@/lib/workforce/industry-awards";
import type { InstrumentConfirmation } from "@/lib/domain/workforce";

type Line = { key: string; rate: string; days: number[] };

function formatBreakMinutes(minutes: number): string {
  if (minutes <= 0) return "—";
  if (minutes % 60 === 0) return formatDurationTotal(minutes / 60, "decimal");
  return `${minutes} min`;
}

function emptyLine(): Line {
  return { key: `L${Math.random().toString(36).slice(2, 9)}`, rate: "", days: [0, 0, 0, 0, 0, 0, 0] };
}

function linesFromGrid(grid: WeekGrid): Line[] {
  if (!grid.rows.length) return [emptyLine()];
  return grid.rows.map((r) => ({
    key: `R-${r.rate}`,
    rate: r.rate,
    days: [...r.days],
  }));
}

function parseHours(raw: string): number {
  const t = raw.trim();
  if (!t) return 0;
  if (t.includes(":")) {
    const [h, m] = t.split(":");
    const hh = Number(h);
    const mm = Number(m);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return 0;
    return Math.max(0, Math.min(24, hh + mm / 60));
  }
  const n = Number(t);
  return Number.isFinite(n) ? Math.max(0, Math.min(24, n)) : 0;
}

function displayCell(hours: number, format: "decimal" | "hm"): string {
  if (!hours) return "";
  if (format === "decimal") {
    const r = Math.round(hours * 100) / 100;
    return String(r);
  }
  const totalMins = Math.round(hours * 60);
  return `${Math.floor(totalMins / 60)}:${String(totalMins % 60).padStart(2, "0")}`;
}

/** Local text while typing; commits parsed hours (and live totals) on change/blur. */
function HoursCell({
  hours,
  format,
  disabled,
  ariaLabel,
  onCommit,
}: {
  hours: number;
  format: "decimal" | "hm";
  disabled?: boolean;
  ariaLabel: string;
  onCommit: (raw: string) => void;
}) {
  const [text, setText] = useState(() => displayCell(hours, format));
  useEffect(() => {
    setText(displayCell(hours, format));
  }, [hours, format]);
  return (
    <input
      disabled={disabled}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onCommit(e.target.value);
      }}
      onBlur={(e) => {
        onCommit(e.target.value);
        setText(displayCell(parseHours(e.target.value), format));
      }}
      className="h-9 w-full rounded-md border border-[#dfe1e6] bg-white px-1 text-center text-[14px] tabular-nums focus-visible:border-[#4c9aff] focus-visible:outline-none disabled:opacity-70 dark:border-border dark:bg-surface"
      aria-label={ariaLabel}
    />
  );
}

export function TimesheetWeekView({
  employeeId,
  employeeName,
  photoUrl,
  statusLabel,
  approvedLine,
  grid,
  readOnly,
  canApprove = false,
  canOwnerException = false,
  backHref = "/employer/payroll/timesheets",
  confirmation = null,
  workplaceIndustryId = null,
  industryLabel = null,
  unpaidMealMinutes = null,
}: {
  employeeId: string;
  employeeName: string;
  photoUrl?: string;
  statusLabel: string;
  approvedLine?: string;
  grid: WeekGrid;
  /** Confirmed instrument for this person. A different confirmed arrangement is not replaced by the workplace industry. */
  confirmation?: InstrumentConfirmation | null;
  workplaceIndustryId?: string | null;
  industryLabel?: string | null;
  unpaidMealMinutes?: number | null;
  /** Processed / locked weeks stay view-only. */
  readOnly?: boolean;
  /** Server-enforced timesheets:approve — create-only users never see Approve. */
  canApprove?: boolean;
  /** Account owner may use audited same-request approve exception. */
  canOwnerException?: boolean;
  backHref?: string;
}) {
  const router = useRouter();
  const [format, setFormat] = useState<"decimal" | "hm">("decimal");
  const [lines, setLines] = useState<Line[]>(() => linesFromGrid(grid));
  const [dirty, setDirty] = useState(false);
  const [ownerException, setOwnerException] = useState(false);
  const [pending, start] = useTransition();
  const locked = !!readOnly;

  const rowTotals = useMemo(() => lines.map((l) => l.days.reduce((s, n) => s + n, 0)), [lines]);
  const dayTotals = useMemo(
    () => [0, 1, 2, 3, 4, 5, 6].map((i) => lines.reduce((s, l) => s + (l.days[i] ?? 0), 0)),
    [lines],
  );
  const grandTotal = useMemo(() => rowTotals.reduce((s, n) => s + n, 0), [rowTotals]);
  const workplaceIndustry = useMemo(
    () => resolveWorkplaceIndustry({ industry: industryLabel, settings: { workplaceIndustryId } }),
    [industryLabel, workplaceIndustryId],
  );
  const dayPay = useMemo(
    () =>
      grid.dates.map((date, i) => {
        const workedMinutes = Math.round(lines.reduce((sum, line) => sum + Math.max(0, line.days[i] ?? 0), 0) * 60);
        return {
          workedMinutes,
          ...payableFromWorkedMinutes({
            workedMinutes,
            confirmation,
            onDate: date,
            workplaceIndustry,
            unpaidMealMinutes,
          }),
        };
      }),
    [lines, grid.dates, confirmation, workplaceIndustry, unpaidMealMinutes],
  );
  const awardApplies = dayPay.some((day) => day.applied);
  const payableHours = dayPay.reduce((sum, day) => sum + day.payableMinutes, 0) / 60;
  const unpaidHours = dayPay.reduce((sum, day) => sum + day.unpaidMinutes, 0) / 60;
  const paidRestHours = dayPay.reduce((sum, day) => sum + day.paidMinutes, 0) / 60;
  const breakBasis = dayPay.find((day) => day.workedMinutes > 0 && !day.applied)?.summary;
  const confirmedRetail =
    confirmation?.reviewStatus === "confirmed" && confirmation.awardCode === "MA000004" && !confirmation.shiftwork;
  const policyNote =
    grandTotal > 0
      ? breakPolicyNote({
          industry: awardApplies ? (confirmedRetail ? workplaceIndustryById("retail") : workplaceIndustry) : null,
          mealMinutes: unpaidMealMinutes,
          blockedReason: awardApplies ? null : breakBasis,
        })
      : null;
  const rateSummary = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of lines) {
      if (!l.rate) continue;
      const t = l.days.reduce((s, n) => s + n, 0);
      if (t <= 0) continue;
      map.set(l.rate, (map.get(l.rate) ?? 0) + t);
    }
    return [...map.entries()];
  }, [lines]);

  function updateLine(key: string, patch: Partial<Line> | ((line: Line) => Line)) {
    if (locked) return;
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        return typeof patch === "function" ? patch(l) : { ...l, ...patch };
      }),
    );
    setDirty(true);
  }

  function setDay(key: string, dayIdx: number, raw: string) {
    updateLine(key, (l) => {
      const days = [...l.days];
      days[dayIdx] = parseHours(raw);
      return { ...l, days };
    });
  }

  function persist(approve: boolean) {
    const payload = lines
      .filter((l) => l.rate && l.days.some((h) => h > 0))
      .map((l) => ({ earningsRate: l.rate, days: l.days }));
    if (!payload.length && approve) {
      toast.error("Add hours before approving.");
      return;
    }
    if (approve && !canApprove) {
      toast.error("You can save hours but not approve them.");
      return;
    }
    start(async () => {
      const res = await saveWeeklyTimesheet({
        employeeId,
        monday: grid.monday,
        lines: payload,
        approve,
        sameApproverException: approve && ownerException ? true : undefined,
      });
      if (res.ok) {
        toast.success(
          approve
            ? ownerException
              ? "Timesheet approved (owner exception)."
              : "Timesheet approved."
            : res.data?.unchanged
              ? "No changes — hours already saved."
              : "Timesheet saved.",
        );
        setDirty(false);
        router.refresh();
        if (approve) router.push(backHref);
      } else toast.error(res.error);
    });
  }

  return (
    <div className="pb-24">
      <Link href={backHref} className="text-[13px] text-[#6b7785] hover:text-[#0052cc] dark:text-muted-foreground dark:hover:text-primary">
        Timesheets
      </Link>
      <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-[#172b4d] dark:text-foreground">
        Timesheet for {weekTitle(grid.monday, grid.sunday)}
      </h1>

      <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <Avatar name={employeeName} src={photoUrl} className="size-10" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[16px] font-semibold text-[#172b4d] dark:text-foreground">{employeeName}</p>
              <XeroStatusPill
                tone={
                  statusLabel === "Approved"
                    ? "approved"
                    : statusLabel === "Pending approval"
                      ? "pending"
                      : statusLabel === "Declined" || statusLabel === "Returned"
                        ? "declined"
                        : "neutral"
                }
              >
                {statusLabel}
              </XeroStatusPill>
            </div>
            {approvedLine ? <p className="mt-0.5 text-[13px] text-[#6b7785]">{approvedLine}</p> : null}
          </div>
        </div>

        <div className="text-right">
          <p className="mb-1.5 inline-flex items-center gap-1 text-[13px] text-[#6b7785]">
            Display format
            <Info className="size-3.5" aria-hidden />
          </p>
          <div className="inline-flex overflow-hidden rounded-md border border-[#dfe1e6] dark:border-border">
            <button
              type="button"
              onClick={() => setFormat("hm")}
              className={cn(
                "px-3 py-1.5 text-[13px] font-medium",
                format === "hm" ? "bg-[#0052cc] text-white dark:bg-primary" : "bg-white text-[#42526e] hover:bg-[#f4f5f7] dark:bg-surface dark:text-muted-foreground",
              )}
            >
              Hours and minutes (8:30)
            </button>
            <button
              type="button"
              onClick={() => setFormat("decimal")}
              className={cn(
                "px-3 py-1.5 text-[13px] font-medium",
                format === "decimal" ? "bg-[#0052cc] text-white dark:bg-primary" : "bg-white text-[#42526e] hover:bg-[#f4f5f7] dark:bg-surface dark:text-muted-foreground",
              )}
            >
              Decimal (8.5)
            </button>
          </div>
        </div>
      </div>

      <div className="mt-6 overflow-hidden rounded-lg border border-[#dfe1e6] bg-white dark:border-border dark:bg-surface">
        <div className="border-b border-[#dfe1e6] px-4 py-3 text-[15px] font-semibold text-[#172b4d] dark:border-border dark:text-foreground">
          {weekRangeHeading(grid.monday, grid.sunday)}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                <th className="min-w-[200px] px-3 py-3 font-medium">Earnings rate</th>
                {grid.dayHeaders.map((d) => (
                  <th key={d.date} className="min-w-[72px] px-1 py-3 text-center font-medium whitespace-nowrap">
                    {d.label} {d.dayNum}
                  </th>
                ))}
                <th className="px-3 py-3 text-right font-medium whitespace-nowrap">Total</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line, rowIdx) => (
                <tr key={line.key} className="border-b border-[#ebecf0] dark:border-border">
                  <td className="px-3 py-2">
                    <select
                      disabled={locked}
                      value={line.rate}
                      onChange={(e) => updateLine(line.key, { rate: e.target.value })}
                      className="h-9 w-full min-w-[180px] rounded-md border border-[#dfe1e6] bg-white px-2 text-[14px] text-[#172b4d] focus-visible:border-[#4c9aff] focus-visible:outline-none disabled:opacity-70 dark:border-border dark:bg-surface dark:text-foreground"
                      aria-label={`Earnings rate row ${rowIdx + 1}`}
                    >
                      <option value="">Select an earnings rate</option>
                      {EARNINGS_RATES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                      {line.rate && !(EARNINGS_RATES as readonly string[]).includes(line.rate) ? (
                        <option value={line.rate}>{line.rate}</option>
                      ) : null}
                    </select>
                  </td>
                  {line.days.map((h, i) => (
                    <td key={i} className="px-1 py-2">
                      <HoursCell
                        disabled={locked}
                        hours={h}
                        format={format}
                        ariaLabel={`${grid.dayHeaders[i]?.label} hours at work`}
                        onCommit={(raw) => setDay(line.key, i, raw)}
                      />
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right font-medium whitespace-nowrap tabular-nums text-[#172b4d] dark:text-foreground">
                    {formatDurationTotal(rowTotals[rowIdx] ?? 0, format)}
                  </td>
                  <td className="px-1 py-2">
                    {!locked ? (
                      <button
                        type="button"
                        className="rounded p-1.5 text-[#6b7785] hover:bg-[#f4f5f7] hover:text-[#de350b]"
                        aria-label="Remove line"
                        onClick={() => {
                          setLines((prev) => (prev.length <= 1 ? [emptyLine()] : prev.filter((l) => l.key !== line.key)));
                          setDirty(true);
                        }}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
              <tr className="bg-[#fafbfc] dark:bg-surface-subtle">
                <td className="px-3 py-3 font-medium text-[#172b4d] dark:text-foreground">Totals</td>
                {dayTotals.map((h, i) => (
                  <td key={i} className="px-1 py-3 text-center font-medium tabular-nums text-[#172b4d] dark:text-foreground">
                    {formatDurationTotal(h, format)}
                  </td>
                ))}
                <td className="px-3 py-3 text-right text-[16px] font-semibold whitespace-nowrap tabular-nums">{formatDurationTotal(grandTotal, format)}</td>
                <td />
              </tr>
              {awardApplies && grandTotal > 0 ? (
                <>
                  <tr className="border-t border-[#dfe1e6] text-[#42526e] dark:border-border dark:text-muted-foreground">
                    <td className="px-3 py-2 text-[13px]">Unpaid meal</td>
                    {dayPay.map((day, i) => (
                      <td key={i} className="px-1 py-2 text-center text-[13px] tabular-nums">
                        {formatBreakMinutes(day.unpaidMinutes)}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right text-[13px] whitespace-nowrap tabular-nums">{formatBreakMinutes(Math.round(unpaidHours * 60))}</td>
                    <td />
                  </tr>
                  <tr className="text-[#42526e] dark:text-muted-foreground">
                    <td className="px-3 py-2 text-[13px]">Paid rest (kept)</td>
                    {dayPay.map((day, i) => (
                      <td key={i} className="px-1 py-2 text-center text-[13px] tabular-nums">
                        {formatBreakMinutes(day.paidMinutes)}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right text-[13px] whitespace-nowrap tabular-nums">{formatBreakMinutes(Math.round(paidRestHours * 60))}</td>
                    <td />
                  </tr>
                  <tr className="bg-[#f4f5f7] font-medium text-[#172b4d] dark:bg-neutral-bg dark:text-foreground">
                    <td className="px-3 py-3">Payable hours</td>
                    {dayPay.map((day, i) => (
                      <td key={i} className="px-1 py-3 text-center tabular-nums">
                        {day.workedMinutes > 0 ? formatDurationTotal(day.payableMinutes / 60, format) : "—"}
                      </td>
                    ))}
                    <td className="px-3 py-3 text-right text-[16px] font-semibold whitespace-nowrap tabular-nums">{formatDurationTotal(payableHours, format)}</td>
                    <td />
                  </tr>
                </>
              ) : null}
            </tbody>
          </table>
        </div>
        {!locked ? (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-4 py-3 text-[14px] font-medium text-[#0052cc] hover:underline dark:text-primary"
            onClick={() => {
              setLines((prev) => [...prev, emptyLine()]);
              setDirty(true);
            }}
          >
            <Plus className="size-4" /> Add new line
          </button>
        ) : null}
      </div>

      {policyNote ? (
        <p className="mt-4 max-w-3xl text-[13px] leading-5 text-[#42526e] dark:text-muted-foreground">
          {policyNote}
          {awardApplies ? null : " Payable hours stay equal to the hours entered."}{" "}
          <Link href="/employer/payroll/settings" className="font-medium text-[#0052cc] hover:underline dark:text-primary">
            Payroll settings
          </Link>
        </p>
      ) : null}

      <div className="mt-6 flex justify-end">
        <div className="w-full max-w-sm space-y-2 text-[14px]">
          {rateSummary.map(([rate, hours]) => (
            <div key={rate} className="flex justify-between gap-4 text-[#172b4d] dark:text-foreground">
              <span>{rate}</span>
              <span className="tabular-nums">{formatDurationTotal(hours, format)}</span>
            </div>
          ))}
          {awardApplies && unpaidHours > 0 ? (
            <div className="flex justify-between gap-4 text-[#42526e] dark:text-muted-foreground">
              <span>Unpaid meal</span>
              <span className="tabular-nums">− {formatBreakMinutes(Math.round(unpaidHours * 60))}</span>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-4 rounded-md bg-[#f4f5f7] px-4 py-3 dark:bg-neutral-bg">
            <span className="font-medium text-[#172b4d] dark:text-foreground">
              {awardApplies && grandTotal > 0 ? "Payable hours" : "Pay period total"}
            </span>
            <span className="text-[22px] font-semibold tabular-nums text-[#172b4d] dark:text-foreground">
              {formatDurationTotal(awardApplies && grandTotal > 0 ? payableHours : grandTotal, format)}
            </span>
          </div>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#dfe1e6] bg-white/95 px-4 py-3 backdrop-blur dark:border-border dark:bg-surface/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <Link
            href={backHref}
            className="inline-flex h-10 items-center rounded-md border border-[#dfe1e6] px-4 text-[14px] font-medium text-[#172b4d] hover:bg-[#f4f5f7] dark:border-border dark:text-foreground"
          >
            Close
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            {canApprove && canOwnerException ? (
              <label className="mr-2 flex items-center gap-2 text-[13px] text-[#42526e] dark:text-muted-foreground">
                <input
                  type="checkbox"
                  checked={ownerException}
                  onChange={(e) => setOwnerException(e.target.checked)}
                  disabled={locked || pending}
                />
                Owner exception (audit)
              </label>
            ) : null}
            <button
              type="button"
              disabled={locked || pending || !dirty}
              onClick={() => persist(false)}
              className="inline-flex h-10 items-center rounded-md border border-[#dfe1e6] bg-white px-4 text-[14px] font-medium text-[#172b4d] disabled:opacity-40 dark:border-border dark:bg-surface dark:text-foreground"
            >
              {pending ? "Saving…" : "Save changes"}
            </button>
            {canApprove ? (
              <button
                type="button"
                disabled={locked || pending}
                onClick={() => persist(true)}
                title={
                  ownerException
                    ? "Approve using audited owner exception (may include hours you entered)"
                    : "Approve submitted hours for this week (not your own submissions)"
                }
                className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[#0052cc] px-4 text-[14px] font-medium text-white hover:bg-[#0747a6] disabled:opacity-40 dark:bg-primary"
              >
                <Check className="size-4" />
                Approve
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

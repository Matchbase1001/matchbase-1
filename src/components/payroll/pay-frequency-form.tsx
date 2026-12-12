"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createPayFrequency, deletePayFrequency } from "@/server/actions/payroll-settings";
import { addCalendarDays, periodEnding } from "@/lib/payroll/pay-period";
import { parseFlexibleDate } from "@/lib/dates/flexible-date";
import { DateField } from "@/components/ui/date-field";
import { XeroPanel } from "@/components/payroll/payroll-chrome";

type Frequency = "weekly" | "fortnightly" | "monthly";

const FREQUENCIES: { id: Frequency; label: string }[] = [
  { id: "weekly", label: "Weekly" },
  { id: "fortnightly", label: "Fortnightly" },
  { id: "monthly", label: "Monthly" },
];

export interface PayFrequencyRow {
  id: string;
  label: string;
  payPeriod: string;
  nextPayPeriod: string;
  nextPaymentDate: string;
  inUse: boolean;
}

function mondayOnOrBefore(iso: string): string {
  const date = new Date(`${iso.slice(0, 10)}T12:00:00`);
  const offset = date.getDay() === 0 ? -6 : 1 - date.getDay();
  return addCalendarDays(iso, offset);
}

function formatAu(iso: string): string {
  const date = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export function PayFrequenciesPanel({
  rows,
  canManage,
  today,
}: {
  rows: PayFrequencyRow[];
  canManage: boolean;
  today: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [frequency, setFrequency] = useState<Frequency | "">("");
  const [label, setLabel] = useState("");
  const [labelEdited, setLabelEdited] = useState(false);
  const [periodStart, setPeriodStart] = useState(mondayOnOrBefore(today));
  const [paymentDate, setPaymentDate] = useState(periodEnding("weekly", mondayOnOrBefore(today)));
  const [paymentEdited, setPaymentEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const periodEnd = useMemo(
    () => (frequency && parseFlexibleDate(periodStart) ? periodEnding(frequency, periodStart) : ""),
    [frequency, periodStart],
  );

  function chooseFrequency(next: Frequency | "") {
    setFrequency(next);
    setError(null);
    if (!next) {
      if (!labelEdited) setLabel("");
      return;
    }
    if (!labelEdited) setLabel(FREQUENCIES.find((item) => item.id === next)?.label ?? "");
    if (!paymentEdited && parseFlexibleDate(periodStart)) setPaymentDate(periodEnding(next, periodStart));
  }

  function chooseStart(next: string) {
    setPeriodStart(next);
    setError(null);
    if (frequency && !paymentEdited && parseFlexibleDate(next)) setPaymentDate(periodEnding(frequency, next));
  }

  function save() {
    if (!canManage) {
      setError("You need payroll settings access to add a pay frequency.");
      return;
    }
    start(async () => {
      setError(null);
      if (!frequency) {
        setError("Choose weekly, fortnightly, or monthly.");
        return;
      }
      const res = await createPayFrequency({ frequency, label, periodStart, paymentDate });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`${label} saved. Choose it on each employee who should be paid on this calendar.`);
      setOpen(false);
      router.refresh();
    });
  }

  function remove(row: PayFrequencyRow) {
    if (!canManage || row.inUse) return;
    start(async () => {
      setError(null);
      const res = await deletePayFrequency({ id: row.id });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`${row.label} removed.`);
      router.refresh();
    });
  }

  return (
    <XeroPanel>
      <div className="flex items-center justify-between gap-3 border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
        <h2 className="text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Pay Frequencies</h2>
        <button
          type="button"
          disabled={!canManage || pending}
          onClick={() => {
            setOpen((value) => !value);
            setError(null);
          }}
          className="inline-flex h-9 items-center rounded-md border border-[#dfe1e6] bg-white px-3 text-[14px] font-medium text-[#172b4d] disabled:cursor-not-allowed disabled:opacity-60 dark:border-border dark:bg-surface dark:text-foreground"
        >
          {open ? "Close" : "Add"}
        </button>
      </div>
      {open ? (
        <div className="space-y-4 border-b border-[#dfe1e6] px-4 py-4 dark:border-border">
          <p className="max-w-3xl text-[13px] leading-5 text-[#42526e] dark:text-muted-foreground">
            Choose how often this workplace pays, the first day of the first pay period, and the date employees are paid for that period. Later pay runs repeat from these dates. Employees keep an empty pay frequency until you choose one on their profile.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-[13px] text-[#172b4d] dark:text-foreground">
              <span className="mb-1.5 block font-medium">Pay period</span>
              <select
                value={frequency}
                disabled={pending}
                onChange={(event) => chooseFrequency(event.target.value as Frequency | "")}
                className="h-9 w-full rounded-md border border-[#dfe1e6] bg-white px-2 text-[14px] dark:border-border dark:bg-surface"
              >
                <option value="">Select a pay period</option>
                {FREQUENCIES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[13px] text-[#172b4d] dark:text-foreground">
              <span className="mb-1.5 block font-medium">Name</span>
              <input
                value={label}
                disabled={pending}
                maxLength={60}
                onChange={(event) => {
                  setLabel(event.target.value);
                  setLabelEdited(true);
                  setError(null);
                }}
                className="h-9 w-full rounded-md border border-[#dfe1e6] bg-white px-2 text-[14px] dark:border-border dark:bg-surface"
              />
            </label>
            <label className="block text-[13px] text-[#172b4d] dark:text-foreground">
              <span className="mb-1.5 block font-medium">First period starts</span>
              <DateField
                value={periodStart}
                disabled={pending}
                onChange={(event) => chooseStart(event.target.value)}
                className="h-9 w-full rounded-md border border-[#dfe1e6] bg-white px-2 text-[14px] text-[#172b4d] dark:border-border dark:bg-surface dark:text-foreground"
              />
            </label>
            <label className="block text-[13px] text-[#172b4d] dark:text-foreground">
              <span className="mb-1.5 block font-medium">First payment date</span>
              <DateField
                value={paymentDate}
                disabled={pending}
                onChange={(event) => {
                  setPaymentDate(event.target.value);
                  setPaymentEdited(true);
                  setError(null);
                }}
                className="h-9 w-full rounded-md border border-[#dfe1e6] bg-white px-2 text-[14px] text-[#172b4d] dark:border-border dark:bg-surface dark:text-foreground"
              />
            </label>
          </div>
          {frequency && periodEnd ? (
            <p className="text-[13px] text-[#42526e] dark:text-muted-foreground">
              First pay period: {formatAu(periodStart)} – {formatAu(periodEnd)}. Employees are paid on {formatAu(paymentDate)} for that period.
            </p>
          ) : null}
          {error ? <p className="text-[13px] text-[#de350b]">{error}</p> : null}
          <button
            type="button"
            disabled={pending || !frequency || !label.trim() || !parseFlexibleDate(periodStart) || !parseFlexibleDate(paymentDate)}
            onClick={save}
            className="inline-flex h-9 items-center rounded-md bg-[#0052cc] px-3 text-[14px] font-medium text-white disabled:opacity-50 dark:bg-primary"
          >
            {pending ? "Saving…" : "Add pay frequency"}
          </button>
        </div>
      ) : null}
      {!rows.length ? (
        <p className="px-4 py-10 text-center text-[14px] text-[#6b7785]">No pay frequencies yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[14px]">
            <thead>
              <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-3 py-3 font-medium">Pay Period</th>
                <th className="px-3 py-3 font-medium">Next Pay Period</th>
                <th className="px-3 py-3 font-medium">Next Payment Date</th>
                <th className="w-24 px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
                  <td className="px-4 py-3">
                    <span className="font-medium text-[#0052cc] dark:text-primary">{row.label}</span>
                  </td>
                  <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{row.payPeriod}</td>
                  <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{row.nextPayPeriod}</td>
                  <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{row.nextPaymentDate}</td>
                  <td className="px-3 py-3 text-right">
                    <button
                      type="button"
                      disabled={!canManage || pending || row.inUse}
                      title={row.inUse ? "This pay frequency is already used by a pay run" : "Remove this pay frequency"}
                      onClick={() => remove(row)}
                      className="text-[13px] font-medium text-[#de350b] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </XeroPanel>
  );
}

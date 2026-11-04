"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { downloadPayslipSummaries } from "@/server/actions/workforce";

export function PayslipDownloadPanel({
  employeeId,
  slips,
}: {
  employeeId: string;
  slips: { id: string; periodLabel: string; payDate: string; netCents: number }[];
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, start] = useTransition();

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function download() {
    if (!selected.length) {
      toast.error("Select at least one payslip.");
      return;
    }
    start(async () => {
      const res = await downloadPayslipSummaries({ employeeId, payslipIds: selected });
      if (!res.ok || !res.data) {
        toast.error(res.ok ? "Download failed." : res.error);
        return;
      }
      const blob = new Blob([res.data.content], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.data.filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${selected.length} payslip${selected.length === 1 ? "" : "s"}.`);
    });
  }

  if (!slips.length) {
    return <p className="px-4 py-10 text-center text-[14px] text-[#6b7785]">No payslips yet — finalise a pay run that includes this employee.</p>;
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
        <h2 className="text-[16px] font-semibold">Payslip History</h2>
        <button
          type="button"
          disabled={pending || !selected.length}
          onClick={download}
          className="rounded-md bg-[#0052cc] px-3 py-1.5 text-[14px] font-medium text-white disabled:opacity-40 dark:bg-primary"
        >
          {pending ? "Preparing…" : "Download selected payslips"}
        </button>
      </div>
      <table className="w-full text-left text-[14px]">
        <thead>
          <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
            <th className="w-10 px-4 py-2">
              <span className="sr-only">Select</span>
            </th>
            <th className="px-3 py-2 font-medium">Period</th>
            <th className="px-3 py-2 font-medium">Payment date</th>
            <th className="px-3 py-2 text-right font-medium">Total pay</th>
          </tr>
        </thead>
        <tbody>
          {slips.map((s) => (
            <tr key={s.id} className="border-b border-[#ebecf0] dark:border-border">
              <td className="px-4 py-2.5">
                <input
                  type="checkbox"
                  checked={selected.includes(s.id)}
                  onChange={() => toggle(s.id)}
                  aria-label={`Select payslip ${s.periodLabel}`}
                />
              </td>
              <td className="px-3 py-2.5">{s.periodLabel}</td>
              <td className="px-3 py-2.5">{s.payDate}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {(s.netCents / 100).toLocaleString("en-AU", { style: "currency", currency: "AUD" })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-4 py-2 text-[12px] text-[#6b7785]">
        Downloads are CSV summaries of synthetic payslip totals — not ATO or bank documents. Finalised does not mean paid.
      </p>
    </>
  );
}

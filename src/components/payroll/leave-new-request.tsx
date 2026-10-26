"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, X } from "lucide-react";
import { toast } from "sonner";
import { scheduleLeaveForEmployee } from "@/server/actions/workforce";
import { cn } from "@/lib/utils";

type Emp = { id: string; name: string };

/** Xero-style “New Request ▾” that opens a schedule-leave dialog. */
export function LeaveNewRequestButton({
  employees,
  variant = "primary",
}: {
  employees: Emp[];
  variant?: "primary" | "outline";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [employeeId, setEmployeeId] = useState(employees[0]?.id ?? "");
  const [kind, setKind] = useState<"annual" | "sick" | "carers" | "unpaid" | "other">("annual");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");

  const canSubmit = Boolean(employeeId && from && to);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex h-10 items-center gap-1.5 rounded-md px-3.5 text-[14px] font-medium",
          variant === "primary"
            ? "bg-[#00875a] text-white hover:bg-[#006644]"
            : "border border-[#0052cc] bg-white text-[#0052cc] hover:bg-[#deebff] dark:border-primary dark:text-primary",
        )}
      >
        New Request
        <ChevronDown className="size-4 opacity-90" aria-hidden />
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal aria-labelledby="leave-new-title">
          <div className="w-full max-w-md rounded-lg bg-white shadow-xl dark:bg-surface">
            <div className="flex items-center justify-between border-b border-[#dfe1e6] px-5 py-4 dark:border-border">
              <h2 id="leave-new-title" className="text-[17px] font-semibold text-[#172b4d] dark:text-foreground">
                New leave request
              </h2>
              <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-[#6b7785] hover:bg-[#f4f5f7]" aria-label="Close">
                <X className="size-5" />
              </button>
            </div>
            <form
              className="space-y-4 px-5 py-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!canSubmit) return;
                start(async () => {
                  const res = await scheduleLeaveForEmployee({
                    employeeId,
                    kind,
                    startsAt: new Date(from).toISOString(),
                    endsAt: new Date(to).toISOString(),
                    note: note || undefined,
                  });
                  if (res.ok) {
                    toast.success("Leave request created.");
                    setOpen(false);
                    setFrom("");
                    setTo("");
                    setNote("");
                    router.refresh();
                  } else toast.error(res.error);
                });
              }}
            >
              <label className="block text-[13px] font-medium text-[#172b4d] dark:text-foreground">
                Employee
                <select
                  className="mt-1.5 h-10 w-full rounded-md border border-[#dfe1e6] bg-white px-3 text-[14px] dark:border-border dark:bg-surface"
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  required
                >
                  {!employees.length ? <option value="">No employees</option> : null}
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[13px] font-medium text-[#172b4d] dark:text-foreground">
                Leave type
                <select
                  className="mt-1.5 h-10 w-full rounded-md border border-[#dfe1e6] bg-white px-3 text-[14px] dark:border-border dark:bg-surface"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as typeof kind)}
                >
                  <option value="annual">Annual leave</option>
                  <option value="sick">Sick leave</option>
                  <option value="carers">Carer&apos;s leave</option>
                  <option value="unpaid">Unpaid leave</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-[13px] font-medium text-[#172b4d] dark:text-foreground">
                  From
                  <input
                    type="datetime-local"
                    required
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    className="mt-1.5 h-10 w-full rounded-md border border-[#dfe1e6] bg-white px-3 text-[14px] dark:border-border dark:bg-surface"
                  />
                </label>
                <label className="block text-[13px] font-medium text-[#172b4d] dark:text-foreground">
                  To
                  <input
                    type="datetime-local"
                    required
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    className="mt-1.5 h-10 w-full rounded-md border border-[#dfe1e6] bg-white px-3 text-[14px] dark:border-border dark:bg-surface"
                  />
                </label>
              </div>
              <label className="block text-[13px] font-medium text-[#172b4d] dark:text-foreground">
                Note <span className="font-normal text-[#6b7785]">(optional)</span>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-md border border-[#dfe1e6] bg-white px-3 text-[14px] dark:border-border dark:bg-surface"
                />
              </label>
              <div className="flex justify-end gap-2 border-t border-[#ebecf0] pt-4 dark:border-border">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="h-9 rounded-md border border-[#dfe1e6] bg-white px-3.5 text-[14px] font-medium text-[#172b4d] dark:border-border dark:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pending || !canSubmit}
                  className={cn(
                    "h-9 rounded-md px-3.5 text-[14px] font-medium text-white disabled:opacity-50",
                    canSubmit ? "bg-[#0052cc] hover:bg-[#0747a6]" : "bg-[#6b7785]",
                  )}
                >
                  {pending ? "Saving…" : "Create"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}

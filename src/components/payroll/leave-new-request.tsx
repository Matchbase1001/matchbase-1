"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Trees, X } from "lucide-react";
import { toast } from "sonner";
import { assignEmployeeLeaveBalances, scheduleLeaveForEmployee } from "@/server/actions/workforce";
import { DateField } from "@/components/ui/date-field";
import { formatLeaveHours, leaveBucket, suggestedLeaveHours } from "@/lib/workforce/leave-balance";
import { cn } from "@/lib/utils";

type Emp = {
  id: string;
  name: string;
  annualRemaining?: number;
  personalRemaining?: number;
  annualAssigned?: number;
  personalAssigned?: number;
  ordinaryHoursPerWeek?: number;
};

/** Intro card on Leave. The close control hides it for this visit. */
export function LeaveIntroBanner() {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div className="relative mb-5 overflow-hidden rounded-3xl border border-card-border bg-surface shadow-card shadow-xs">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <div
          className="flex h-[100px] w-full shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#deebff] via-[#e6fcff] to-[#e3fcef] sm:w-[160px]"
          aria-hidden
        >
          <Trees className="size-12 text-[#0052cc]/70" />
        </div>
        <div className="min-w-0 flex-1 pr-10">
          <p className="text-[17px] font-semibold text-[#172b4d] dark:text-foreground">Employee Leave</p>
          <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-[#6b7785]">
            Manage requests for leave for one or more employees. Review and approve requests, schedule leave, and see
            who&apos;s away. Public holidays used in leave are listed under Payroll settings, Holidays.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setHidden(true)}
          aria-label="Close"
          className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[13px] text-[#6b7785] hover:bg-[#f4f5f7] dark:hover:bg-neutral-bg"
        >
          Close
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}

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
  const [hours, setHours] = useState("");
  const [hoursTouched, setHoursTouched] = useState(false);
  const [tried, setTried] = useState(false);
  const selected = employees.find((e) => e.id === employeeId);
  const bucket = leaveBucket(kind);
  const remaining = bucket === "annual" ? (selected?.annualRemaining ?? 0) : bucket === "personal" ? (selected?.personalRemaining ?? 0) : null;
  const assigned = bucket === "annual" ? (selected?.annualAssigned ?? 0) : bucket === "personal" ? (selected?.personalAssigned ?? 0) : null;
  const requested = Number(hours);
  const hoursOk = bucket == null || (Number.isFinite(requested) && requested > 0 && remaining != null && requested <= remaining + 0.00001);
  const overBalance = bucket != null && Number.isFinite(requested) && requested > 0 && remaining != null && requested > remaining + 0.00001;

  useEffect(() => {
    if (!open || hoursTouched || !bucket) return;
    const suggested = suggestedLeaveHours(from, to, selected?.ordinaryHoursPerWeek);
    setHours(suggested == null ? "" : String(suggested));
  }, [open, hoursTouched, bucket, from, to, selected?.ordinaryHoursPerWeek, employeeId]);

  const canSubmit = Boolean(employeeId && from && to && hoursOk);
  const missingFrom = tried && !from;
  const missingTo = tried && !to;
  const missingHours = tried && bucket != null && !(Number.isFinite(requested) && requested > 0);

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
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white shadow-xl dark:bg-surface">
            <div className="flex items-center justify-between border-b border-[#dfe1e6] px-5 py-4 dark:border-border">
              <h2 id="leave-new-title" className="text-[17px] font-semibold text-[#172b4d] dark:text-foreground">
                New leave request
              </h2>
              <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-[#6b7785] hover:bg-[#f4f5f7]" aria-label="Close">
                <X className="size-5" />
              </button>
            </div>
            <form
              noValidate
              className="space-y-4 px-5 py-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!canSubmit) {
                  setTried(true);
                  const missing = !from ? "leave-from" : !to ? "leave-to" : "leave-hours";
                  document.getElementById(missing)?.focus();
                  return;
                }
                start(async () => {
                  if (to < from) {
                    toast.error("The end date needs to be on or after the start date.");
                    return;
                  }
                  const res = await scheduleLeaveForEmployee({
                    employeeId,
                    kind,
                    startsAt: new Date(`${from}T00:00:00`).toISOString(),
                    endsAt: new Date(`${to}T23:59:59`).toISOString(),
                    note: note || undefined,
                    hours: bucket ? requested : undefined,
                  });
                  if (res.ok) {
                    toast.success("Leave request created.");
                    setOpen(false);
                    setFrom("");
                    setTo("");
                    setNote("");
                    setHours("");
                    setHoursTouched(false);
                    setTried(false);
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
                  onChange={(e) => {
                    setEmployeeId(e.target.value);
                    setHoursTouched(false);
                  }}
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
                  onChange={(e) => {
                    setKind(e.target.value as typeof kind);
                    setHoursTouched(false);
                  }}
                >
                  <option value="annual">Annual leave</option>
                  <option value="sick">Sick leave</option>
                  <option value="carers">Carer&apos;s leave</option>
                  <option value="unpaid">Unpaid leave</option>
                  <option value="other">Other</option>
                </select>
              </label>
              {bucket && remaining != null ? (
                <div className="rounded-md border border-[#dfe1e6] dark:border-border">
                  <div className="flex items-center justify-between border-b border-[#ebecf0] px-3 py-2 text-[13px] dark:border-border">
                    <span className="font-medium">Available balance</span>
                    <span className="text-[#6b7785]">Hours</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2.5 text-[14px]">
                    <span>{bucket === "annual" ? "Annual leave" : "Personal leave"}</span>
                    <span className="font-medium text-[#0052cc] dark:text-primary">{formatLeaveHours(remaining)}</span>
                  </div>
                  {assigned === 0 ? (
                    <p className="border-t border-[#ebecf0] px-3 py-2 text-[12px] text-[#6b7785] dark:border-border">
                      No hours are assigned yet. Set them with Assign leave type on the employee’s Leave tab.
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-[13px] text-[#6b7785]">Unpaid and other leave are not taken from a paid balance.</p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-[13px] font-medium text-[#172b4d] dark:text-foreground" htmlFor="leave-from">
                  From
                  <DateField
                    id="leave-from"
                    value={from}
                    aria-invalid={missingFrom || undefined}
                    onChange={(e) => setFrom(e.target.value)}
                    className={cn(
                      "mt-1.5 h-10 w-full rounded-md border bg-white px-3 text-[14px] dark:bg-surface",
                      missingFrom ? "border-[#de350b]" : "border-[#dfe1e6] dark:border-border",
                    )}
                  />
                  {missingFrom ? <p className="mt-1 text-[12px] text-[#de350b]">Choose a start date.</p> : null}
                </label>
                <label className="block text-[13px] font-medium text-[#172b4d] dark:text-foreground" htmlFor="leave-to">
                  To
                  <DateField
                    id="leave-to"
                    value={to}
                    min={from || undefined}
                    aria-invalid={missingTo || undefined}
                    onChange={(e) => setTo(e.target.value)}
                    className={cn(
                      "mt-1.5 h-10 w-full rounded-md border bg-white px-3 text-[14px] dark:bg-surface",
                      missingTo ? "border-[#de350b]" : "border-[#dfe1e6] dark:border-border",
                    )}
                  />
                  {missingTo ? <p className="mt-1 text-[12px] text-[#de350b]">Choose an end date.</p> : null}
                </label>
              </div>
              {bucket ? (
                <div>
                  <label className="block text-[13px] font-medium text-[#172b4d] dark:text-foreground" htmlFor="leave-hours">
                    Hours
                    <input
                      id="leave-hours"
                      inputMode="decimal"
                      value={hours}
                      aria-invalid={missingHours || overBalance || undefined}
                      onChange={(e) => {
                        setHoursTouched(true);
                        setHours(e.target.value);
                      }}
                      className={cn(
                        "mt-1.5 h-10 w-full rounded-md border bg-white px-3 text-[14px] dark:bg-surface",
                        missingHours || overBalance ? "border-[#de350b]" : "border-[#dfe1e6] dark:border-border",
                      )}
                    />
                  </label>
                  {missingHours ? <p className="mt-1 text-[12px] text-[#de350b]">Enter the hours to take.</p> : null}
                  {overBalance && remaining != null ? (
                    <p className="mt-1 text-[12px] text-[#de350b]">
                      This is more than the {formatLeaveHours(remaining)} hours remaining.
                    </p>
                  ) : null}
                  {Number.isFinite(requested) && requested > 0 && remaining != null && !overBalance ? (
                    <p className="mt-2 text-[13px] text-[#6b7785]">
                      Total request {formatLeaveHours(requested)} hours. Remaining after this request would be {formatLeaveHours(Math.max(0, remaining - requested))} hours.
                    </p>
                  ) : null}
                </div>
              ) : null}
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
                  disabled={pending || overBalance}
                  className="h-9 rounded-md bg-[#0052cc] px-3.5 text-[14px] font-medium text-white hover:bg-[#0747a6] disabled:opacity-50"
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

/** Sets the assigned hours. Requests can only take what is still remaining. */
export function AssignLeaveBalanceButton({
  employeeId,
  annualHours,
  personalHours,
}: {
  employeeId: string;
  annualHours: number;
  personalHours: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [annual, setAnnual] = useState(String(annualHours || ""));
  const [personal, setPersonal] = useState(String(personalHours || ""));

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setAnnual(String(annualHours || ""));
          setPersonal(String(personalHours || ""));
          setOpen(true);
        }}
        className="rounded-md border border-[#dfe1e6] px-3 py-1.5 text-[14px] font-medium dark:border-border"
      >
        Assign leave type
      </button>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal aria-labelledby="leave-balance-title">
          <form
            className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl dark:bg-surface"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await assignEmployeeLeaveBalances({
                  employeeId,
                  annualHours: Number(annual) || 0,
                  personalHours: Number(personal) || 0,
                });
                if (res.ok) {
                  toast.success("Leave balance saved.");
                  setOpen(false);
                  router.refresh();
                } else toast.error(res.error);
              });
            }}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 id="leave-balance-title" className="text-[17px] font-semibold">Assign leave hours</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded p-1 text-[#6b7785]">
                <X className="size-5" />
              </button>
            </div>
            <p className="mb-4 text-[13px] text-[#6b7785]">
              These are the hours available to request. A request can only take hours that are still remaining. This is not a calculated accrual.
            </p>
            <label className="mb-3 block text-[13px] font-medium">
              Annual leave hours
              <input value={annual} inputMode="decimal" onChange={(e) => setAnnual(e.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-[#dfe1e6] px-3 text-[14px] dark:border-border dark:bg-surface" />
            </label>
            <label className="mb-4 block text-[13px] font-medium">
              Personal leave hours
              <span className="mt-0.5 block font-normal text-[#6b7785]">Sick leave and carer&apos;s leave share this balance.</span>
              <input value={personal} inputMode="decimal" onChange={(e) => setPersonal(e.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-[#dfe1e6] px-3 text-[14px] dark:border-border dark:bg-surface" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-md border border-[#dfe1e6] px-3.5 text-[14px] font-medium dark:border-border">Cancel</button>
              <button type="submit" disabled={pending} className="h-9 rounded-md bg-[#0052cc] px-3.5 text-[14px] font-medium text-white disabled:opacity-50">{pending ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}

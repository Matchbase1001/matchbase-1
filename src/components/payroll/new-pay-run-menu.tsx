"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { unlockWithPasscode } from "@/server/actions/passcode";
import { createSyntheticPayRun } from "@/server/actions/workforce";
import { Field, Input } from "@/components/ui/form-controls";
import { Dialog, DialogContent, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/overlay";
import type { PayRunPicker, PickerPeriod } from "@/lib/payroll/pay-period";
import { cn } from "@/lib/utils";

type Kind = "regular" | "unscheduled";

function FindSelect({
  label,
  placeholder,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  placeholder: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);
  const selected = options.find((option) => option.id === value);
  const shown = options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()));

  function place() {
    const rect = inputRef.current?.getBoundingClientRect();
    if (!rect) return;
    setBox({ top: rect.bottom + 4, left: rect.left, width: rect.width });
  }

  useEffect(() => {
    if (!open) return;
    place();
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target)) return;
      if ((target as HTMLElement).closest?.("[data-find-list]")) return;
      setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <label className="mb-1.5 block text-[13px] font-medium text-[#42526e] dark:text-muted-foreground">{label}</label>
      <div className={cn("relative", disabled && "opacity-60")}>
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={label}
          disabled={disabled}
          placeholder={placeholder}
          value={open ? query : selected?.label ?? ""}
          onMouseDown={() => {
            if (disabled) return;
            setQuery("");
            setOpen(true);
          }}
          onFocus={() => {
            if (disabled) return;
            setQuery("");
            setOpen(true);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          className="h-11 w-full rounded-md border border-[#dfe1e6] bg-white px-3 pr-10 text-[15px] text-[#172b4d] outline-none placeholder:text-[#97a0af] focus:border-[#4c9aff] disabled:bg-[#f4f5f7] disabled:text-[#97a0af] dark:border-border dark:bg-surface dark:text-foreground dark:disabled:bg-neutral-bg"
        />
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-[#6b7785]" aria-hidden />
      </div>
      {open && !disabled && box
        ? createPortal(
        <ul
          id={listId}
          data-find-list
          role="listbox"
          style={{ top: box.top, left: box.left, width: box.width }}
          className="fixed z-[80] max-h-64 overflow-auto rounded-md border border-[#dfe1e6] bg-white py-1 shadow-lg dark:border-border dark:bg-surface"
        >
          {shown.length ? (
            shown.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={option.id === value}
                  className={cn(
                    "block w-full px-3 py-2.5 text-left text-[15px] text-[#172b4d] hover:bg-[#deebff] dark:text-foreground dark:hover:bg-primary/15",
                    option.id === value && "bg-[#deebff] dark:bg-primary/15",
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onChange(option.id);
                    setOpen(false);
                    setQuery("");
                  }}
                >
                  {option.label}
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-2.5 text-[14px] text-[#6b7785]">No matches</li>
          )}
        </ul>,
        document.body,
      )
        : null}
    </div>
  );
}

export function NewPayRunMenu({
  picker,
  pendingTimesheets,
  unlocked,
  initialKind,
  initialStart,
  initialScheduleId,
}: {
  picker: PayRunPicker;
  pendingTimesheets: number;
  unlocked: boolean;
  initialKind?: Kind | null;
  initialStart?: string;
  initialScheduleId?: string;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind | null>(initialKind ?? null);
  const [regularId, setRegularId] = useState(() => {
    const match = picker.regular.find(
      (period) => period.start === initialStart && (!initialScheduleId || period.scheduleId === initialScheduleId),
    );
    return initialKind === "regular" ? match?.id ?? "" : "";
  });
  const [frequencyId, setFrequencyId] = useState("");
  const [yearId, setYearId] = useState("");
  const [periodId, setPeriodId] = useState("");
  const [passcode, setPasscode] = useState("");
  const [needsPasscode, setNeedsPasscode] = useState(!unlocked);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const yearPeriods = picker.periods.filter((period) => period.id.startsWith(`${frequencyId}:`) && period.yearId === yearId);
  const chosen: PickerPeriod | undefined =
    kind === "regular"
      ? picker.regular.find((period) => period.id === regularId)
      : yearPeriods.find((period) => period.id === periodId);

  function open(next: Kind) {
    setError(null);
    setKind(next);
  }

  function submit() {
    if (!chosen) {
      setError("Select a pay period.");
      return;
    }
    start(async () => {
      if (needsPasscode) {
        const unlockedNow = await unlockWithPasscode(passcode);
        if (!unlockedNow.ok) {
          setError(unlockedNow.error);
          setPasscode("");
          return;
        }
        setNeedsPasscode(false);
      }
      const res = await createSyntheticPayRun({
        payScheduleId: chosen.scheduleId,
        periodStart: chosen.start,
        periodEnd: chosen.end,
        payDate: chosen.payDate,
        unscheduled: kind === "unscheduled",
      });
      if (!res.ok) {
        if (res.error.toLowerCase().includes("passcode")) setNeedsPasscode(true);
        setError(res.error);
        return;
      }
      toast.success("Draft pay run ready. Review each payslip, then finalise. Nothing has been paid.");
      if (res.data?.payRunId) router.push(`/employer/payroll/pay-runs/${res.data.payRunId}`);
      else router.refresh();
    });
  }

  const ready = Boolean(chosen) && (!needsPasscode || passcode.length === 4);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="inline-flex h-10 items-center gap-2 rounded-md bg-[#0052cc] px-3.5 text-[14px] font-medium text-white hover:bg-[#0747a6]"
          >
            New pay run
            <ChevronDown className="size-4" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80 p-1">
          <DropdownMenuItem className="items-start px-3 py-2.5" onSelect={() => open("regular")}>
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-[#172b4d] dark:text-foreground">Regular pay run</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-[#6b7785]">Run your next regular or recurring pay run</span>
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem className="items-start px-3 py-2.5" onSelect={() => open("unscheduled")}>
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-[#172b4d] dark:text-foreground">Unscheduled pay run</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-[#6b7785]">One off payment or correct a previous pay run</span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={kind != null} onOpenChange={(next) => { if (!next) setKind(null); }}>
        {kind ? (
          <DialogContent
            title={kind === "regular" ? "Create a regular pay run" : "Create an unscheduled pay run"}
            description={
              kind === "regular"
                ? "Pick the next period. Approved hours in that period go on the draft. Nothing is paid."
                : "Pick the calendar, the financial year, then the period. This extra draft does not pay anyone."
            }
            className="max-w-xl"
          >
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                submit();
              }}
            >
              {picker.usingDefaultWeekly ? (
                <p className="text-[13px] leading-relaxed text-[#6b7785]">
                  No pay frequency is saved yet, so periods are Monday–Sunday weeks paid the following Friday.{" "}
                  <a href="/employer/payroll/settings?tab=pay-frequencies" className="font-medium text-[#0052cc] hover:underline">
                    Add a pay frequency
                  </a>
                </p>
              ) : null}

              {kind === "regular" ? (
                <FindSelect
                  label="Select a pay period"
                  placeholder="Find a pay period"
                  options={picker.regular}
                  value={regularId}
                  onChange={(id) => {
                    setRegularId(id);
                    setError(null);
                  }}
                />
              ) : (
                <>
                  <FindSelect
                    label="Pay frequency"
                    placeholder="Find a pay frequency"
                    options={picker.frequencies}
                    value={frequencyId}
                    onChange={(id) => {
                      setFrequencyId(id);
                      setYearId("");
                      setPeriodId("");
                      setError(null);
                    }}
                  />
                  <FindSelect
                    label="Financial year"
                    placeholder="Find a financial year"
                    options={picker.years}
                    value={yearId}
                    disabled={!frequencyId}
                    onChange={(id) => {
                      setYearId(id);
                      setPeriodId("");
                      setError(null);
                    }}
                  />
                  <FindSelect
                    label="Pay period"
                    placeholder="Find a pay period"
                    options={yearPeriods}
                    value={periodId}
                    disabled={!yearId}
                    onChange={(id) => {
                      setPeriodId(id);
                      setError(null);
                    }}
                  />
                </>
              )}

              {pendingTimesheets > 0 && chosen ? (
                <p className="text-[13px] text-[#974f0c]">
                  {pendingTimesheets} timesheet{pendingTimesheets === 1 ? "" : "s"} still need approval. Those hours are left out.
                </p>
              ) : null}

              {needsPasscode ? (
                <Field label="Personal passcode" htmlFor="new-pay-passcode" hint="Same 4-digit passcode as billing and team. Unlocks for 15 minutes.">
                  <Input
                    id="new-pay-passcode"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                    value={passcode}
                    onChange={(event) => setPasscode(event.target.value.replace(/\D/g, "").slice(0, 4))}
                    className="w-32 text-center font-mono tracking-[0.4em]"
                  />
                </Field>
              ) : null}

              {error ? <p className="text-[13px] text-[#bf2600]">{error}</p> : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  className="inline-flex h-10 items-center rounded-md border border-[#dfe1e6] bg-white px-4 text-[14px] font-medium text-[#172b4d] hover:bg-[#f4f5f7] dark:border-border dark:bg-surface dark:text-foreground"
                  onClick={() => setKind(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pending || !ready}
                  className="inline-flex h-10 items-center rounded-md bg-[#0052cc] px-4 text-[14px] font-medium text-white hover:bg-[#0747a6] disabled:bg-[#dfe1e6] disabled:text-[#a5adba]"
                >
                  {pending ? "Creating…" : "Create"}
                </button>
              </div>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ChevronDown, Settings2, X } from "lucide-react";
import { toast } from "sonner";
import type { PayrollOrgSettings } from "@/lib/domain/types";
import { SETTINGS_TABS, type SettingsTab } from "@/lib/payroll/settings-defaults";
import { updatePayrollOrgSettings } from "@/server/actions/payroll-settings";
import { cn } from "@/lib/utils";

export function PayrollSettingsHelpBanner({ hidden }: { hidden: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [optimisticHidden, setOptimisticHidden] = useState(hidden);
  if (optimisticHidden) return null;

  return (
    <div className="relative mb-5 flex flex-col gap-4 rounded-lg border border-[#dfe1e6] bg-white p-4 shadow-sm sm:flex-row sm:items-center dark:border-border dark:bg-surface">
      <div
        className="flex h-[72px] w-full shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#deebff] to-[#e3fcef] sm:w-[96px]"
        aria-hidden
      >
        <Settings2 className="size-9 text-[#0052cc]" />
      </div>
      <p className="min-w-0 flex-1 pr-16 text-[14px] leading-relaxed text-[#42526e] dark:text-muted-foreground">
        Add bank details, accounts, pay frequencies &amp; pay items via the tabs below. You can also set up your
        superannuation funds too. There are plenty of handy tips in the{" "}
        <span className="font-medium text-[#0052cc] dark:text-primary">help guide for Payroll</span>.
      </p>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setOptimisticHidden(true);
          start(async () => {
            const res = await updatePayrollOrgSettings({ helpBannerHidden: true });
            if (!res.ok) {
              setOptimisticHidden(false);
              toast.error(res.error);
              return;
            }
            router.refresh();
          });
        }}
        className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[13px] text-[#6b7785] hover:bg-[#f4f5f7] disabled:opacity-60 dark:hover:bg-neutral-bg"
      >
        Hide help
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}

export function PayrollSettingsTabs({ active }: { active: SettingsTab }) {
  return (
    <nav
      aria-label="Payroll settings"
      className="mb-5 flex gap-0 overflow-x-auto border-b border-[#dfe1e6] dark:border-border"
    >
      {SETTINGS_TABS.map((t) => {
        const isActive = t.id === active;
        return (
          <Link
            key={t.id}
            href={`/employer/payroll/settings?tab=${t.id}`}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "shrink-0 border-b-[3px] px-3 py-2.5 text-[14px] whitespace-nowrap sm:px-4",
              isActive
                ? "border-[#ff8b00] font-semibold text-[#172b4d] dark:border-warning-fg dark:text-foreground"
                : "border-transparent text-[#0052cc] hover:text-[#0747a6] dark:text-primary",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function SettingsHistory({ history }: { history: PayrollOrgSettings["history"] }) {
  return (
    <details className="mt-6 rounded-lg border border-[#dfe1e6] bg-white dark:border-border dark:bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[14px] font-semibold text-[#172b4d] dark:text-foreground [&::-webkit-details-marker]:hidden">
        History
        <ChevronDown className="size-4 text-[#6b7785]" aria-hidden />
      </summary>
      {!history.length ? (
        <p className="border-t border-[#ebecf0] px-4 py-4 text-[13px] text-[#6b7785] dark:border-border">
          No payroll settings changes recorded yet in this demo.
        </p>
      ) : (
        <ul className="divide-y divide-[#ebecf0] border-t border-[#ebecf0] dark:divide-border dark:border-border">
          {history.slice(0, 12).map((h) => (
            <li key={`${h.at}-${h.detail}`} className="px-4 py-3 text-[13px] text-[#42526e] dark:text-muted-foreground">
              <span className="font-medium text-[#172b4d] dark:text-foreground">{h.byName}</span>
              {" · "}
              <span className="tabular-nums">{h.at.slice(0, 19).replace("T", " ")}</span>
              {" · "}
              {h.detail}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

/** Demo-only control that looks like a secondary action but is honestly unavailable. */
export function SettingsOutlineButton({
  children,
  className,
  unavailableLabel = "Unavailable in demo",
}: {
  children: React.ReactNode;
  className?: string;
  unavailableLabel?: string;
}) {
  return (
    <button
      type="button"
      disabled
      title={unavailableLabel}
      aria-label={`${typeof children === "string" ? children : "Action"} — ${unavailableLabel}`}
      className={cn(
        "inline-flex h-9 cursor-not-allowed items-center rounded-md border border-[#dfe1e6] bg-[#f4f5f7] px-3 text-[14px] font-medium text-[#6b7785] opacity-80 dark:border-border dark:bg-neutral-bg dark:text-muted-foreground",
        className,
      )}
    >
      {children}
      <span className="sr-only"> ({unavailableLabel})</span>
    </button>
  );
}

export function SettingsSelect({
  id,
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  options: readonly string[];
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="block text-[13px] text-[#172b4d] dark:text-foreground">
      <span className="mb-1.5 block font-medium">{label}</span>
      <select
        id={id}
        name={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-md border border-[#dfe1e6] bg-white px-3 text-[14px] text-[#172b4d] focus-visible:border-[#4c9aff] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-border dark:bg-surface dark:text-foreground"
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

export function RowMenu() {
  return (
    <button
      type="button"
      disabled
      title="Unavailable in demo"
      className="inline-flex size-8 cursor-not-allowed items-center justify-center rounded text-[#6b7785] opacity-60"
      aria-label="More actions — Unavailable in demo"
    >
      <span className="text-lg leading-none" aria-hidden>
        ⋮
      </span>
    </button>
  );
}

export function SaveStatusLine({
  pending,
  dirty,
  error,
  savedAt,
}: {
  pending: boolean;
  dirty: boolean;
  error: string | null;
  savedAt: string | null;
}) {
  if (pending) return <p className="text-[13px] text-[#6b7785]">Saving…</p>;
  if (error) return <p className="text-[13px] text-[#de350b]">{error}</p>;
  if (dirty) return <p className="text-[13px] text-[#ff8b00]">Unsaved changes</p>;
  if (savedAt) return <p className="text-[13px] text-[#00875a]">Saved {savedAt}</p>;
  return <p className="text-[13px] text-[#6b7785]">All changes saved</p>;
}

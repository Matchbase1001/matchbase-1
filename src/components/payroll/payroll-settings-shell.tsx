import Link from "next/link";
import { ChevronDown, Settings2, X } from "lucide-react";
import { SETTINGS_TABS, type SettingsTab } from "@/lib/payroll/settings-defaults";
import { cn } from "@/lib/utils";

export function PayrollSettingsHelpBanner() {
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
      <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-[13px] text-[#6b7785]">
        Hide help
        <X className="size-3.5" aria-hidden />
      </span>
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

export function SettingsHistory() {
  return (
    <details className="mt-6 rounded-lg border border-[#dfe1e6] bg-white dark:border-border dark:bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[14px] font-semibold text-[#172b4d] dark:text-foreground [&::-webkit-details-marker]:hidden">
        History
        <ChevronDown className="size-4 text-[#6b7785]" aria-hidden />
      </summary>
      <p className="border-t border-[#ebecf0] px-4 py-4 text-[13px] text-[#6b7785] dark:border-border">
        No payroll settings changes recorded yet in this demo.
      </p>
    </details>
  );
}

export function SettingsOutlineButton({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-9 cursor-default items-center rounded-md border border-[#0052cc] bg-white px-3 text-[14px] font-medium text-[#0052cc] dark:border-primary dark:text-primary",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function SettingsSelect({
  id,
  label,
  options,
  defaultValue,
}: {
  id: string;
  label: string;
  options: readonly string[];
  defaultValue?: string;
}) {
  return (
    <label className="block text-[13px] text-[#172b4d] dark:text-foreground">
      <span className="mb-1.5 block font-medium">{label}</span>
      <select
        id={id}
        name={id}
        defaultValue={defaultValue ?? options[0]}
        className="h-10 w-full rounded-md border border-[#dfe1e6] bg-white px-3 text-[14px] text-[#172b4d] focus-visible:border-[#4c9aff] focus-visible:outline-none dark:border-border dark:bg-surface dark:text-foreground"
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
      className="inline-flex size-8 items-center justify-center rounded text-[#6b7785] hover:bg-[#f4f5f7] dark:hover:bg-neutral-bg"
      aria-label="More actions"
    >
      <span className="text-lg leading-none" aria-hidden>
        ⋮
      </span>
    </button>
  );
}

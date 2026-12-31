import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const profileCardClass = "rounded-3xl border border-card-border bg-surface p-5 shadow-card sm:p-6";
export const profileInnerClass = "rounded-2xl border border-border bg-surface-subtle p-4";

export function ProfileSectionHeader({
  icon: Icon,
  title,
  action,
}: {
  icon: LucideIcon;
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="flex min-w-0 items-center gap-2 text-lg font-semibold text-navy">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="truncate">{title}</span>
      </h3>
      {action}
    </div>
  );
}

export function ProfileCard({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn(profileCardClass, className)}>{children}</section>;
}

import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "members", label: "Team members", href: "/employer/team" },
  { key: "permissions", label: "Permissions", href: "/employer/team/permissions" },
] as const;

export function TeamTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Team sections" className="mb-6 flex gap-1 border-b border-border">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
            t.key === active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

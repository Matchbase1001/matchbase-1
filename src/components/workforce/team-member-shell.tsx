"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { TEAM_DETAIL_TABS, type TeamDetailTabId } from "@/lib/workforce/team-list";
import { TeamMemberProfileForm } from "@/components/workforce/team-member-profile-form";

export function TeamMemberShell({
  employee,
  workplaces,
  tab,
  children,
}: {
  employee: {
    id: string;
    fullName: string;
    email: string;
    mobile?: string;
    roleTitle: string;
    workplaceIds: string[];
    employmentTypes: string[];
    maxWeeklyHours?: number;
    teamAccess?: "user" | "admin";
    userId?: string;
    status: string;
  };
  workplaces: { id: string; label: string }[];
  tab: TeamDetailTabId;
  children: React.ReactNode;
}) {
  return (
    <div data-testid="team-member-detail">
      <p className="text-[13px] text-muted-foreground">
        <Link href="/employer/employees" className="hover:text-foreground hover:underline">
          My Team
        </Link>
        {" / "}
        <span className="text-foreground">{employee.fullName}</span>
      </p>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <Avatar name={employee.fullName} className="size-14 text-sm" tone={employee.teamAccess === "admin" ? "primary" : "neutral"} />
          <div>
            <p className="text-sm font-medium tracking-wide text-primary">Workplace</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">{employee.fullName}</h1>
              {employee.teamAccess === "admin" ? <Badge tone="primary">Admin</Badge> : null}
              {employee.status === "onboarding" ? <Badge tone="warning">Onboarding</Badge> : null}
              {employee.status === "ended" || employee.status === "inactive" ? <Badge tone="neutral">Archived</Badge> : null}
            </div>
            <p className="mt-1 text-[15px] text-muted-foreground">{employee.roleTitle || "Team member"}</p>
          </div>
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
        <aside className="space-y-4 rounded-xl border border-border bg-surface/80 p-4 backdrop-blur-sm">
          <h2 className="text-sm font-semibold text-foreground">Personal details</h2>
          <TeamMemberProfileForm employee={employee} workplaces={workplaces} canMessage={!!employee.userId} />
        </aside>

        <div className="min-w-0">
          <nav
            aria-label="Team member sections"
            className="relative flex gap-1 overflow-x-auto rounded-xl border border-border/70 bg-surface/60 px-1.5 pt-1.5 backdrop-blur-sm"
          >
            {TEAM_DETAIL_TABS.map((t) => {
              const active = t.id === tab;
              return (
                <Link
                  key={t.id}
                  href={`/employer/employees/${employee.id}?tab=${t.id}`}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "-mb-px flex shrink-0 items-center rounded-lg border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                    active
                      ? "border-primary bg-primary-soft/60 text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
                  )}
                >
                  {t.label}
                </Link>
              );
            })}
          </nav>
          <div className="mt-5">{children}</div>
        </div>
      </div>
    </div>
  );
}

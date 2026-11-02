import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, MessageSquare, Users } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { MetricTile, MetricTileGrid, SidebarHero, SurfaceSection } from "@/components/shell/app-page";
import { MyTeamTable } from "@/components/workforce/my-team-table";
import { employeeInTeamTab } from "@/lib/workforce/team-list";
import { employerTeamHref, employerTeamMessagesHref } from "@/lib/workforce/workplace-hrefs";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";

export const metadata: Metadata = { title: "My Team" };

export default async function EmployeesPage() {
  const ctx = await requireEmployer("employees:view");
  const state = wf(db());
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const counts = {
    users: employees.filter((e) => employeeInTeamTab(e, "users")).length,
    admins: employees.filter((e) => employeeInTeamTab(e, "admins")).length,
    archived: employees.filter((e) => employeeInTeamTab(e, "archived")).length,
  };
  const activeHeadcount = counts.users + counts.admins;

  return (
    <>
      <PageHeader
        eyebrow="Workplace"
        title="Your people, one roster"
        description="Users, admins, and archived teammates in one place — open a profile to message, schedule, or manage access."
      />

      <SidebarHero>
        <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Users className="size-5 text-sidebar-muted" aria-hidden />
              <span className="text-sm font-medium text-sidebar-muted">Active headcount</span>
            </div>
            <p className="mt-3 text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">{activeHeadcount}</p>
            <p className="mt-2 text-sm text-sidebar-muted">
              {activeHeadcount
                ? `${counts.users} user${counts.users === 1 ? "" : "s"} · ${counts.admins} admin${counts.admins === 1 ? "" : "s"}${counts.archived ? ` · ${counts.archived} archived` : ""}`
                : "Nobody on the team yet — they’ll land here when they join"}
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              <Button asChild className="bg-white text-[#14213d] hover:bg-white/90">
                <Link href={employerTeamHref({ tab: "users" })}>
                  Open Users
                  <ArrowRight />
                </Link>
              </Button>
              <Button asChild variant="ghost" className="text-sidebar-foreground hover:bg-white/10 hover:text-sidebar-foreground">
                <Link href={employerTeamMessagesHref()}>
                  <MessageSquare className="size-4" aria-hidden />
                  Message team
                </Link>
              </Button>
            </div>
          </div>
          <p className="max-w-sm text-sm leading-relaxed text-sidebar-muted lg:justify-self-end">
            Profiles hold roles, leave, and pay readiness. Start with Users for day-to-day teammates, or jump to Messages when cover needs a ping.
          </p>
        </div>
      </SidebarHero>

      <MetricTileGrid className="xl:grid-cols-3">
        <MetricTile href={employerTeamHref({ tab: "users" })} label="Users" value={counts.users} sub="Day-to-day teammates" />
        <MetricTile href={employerTeamHref({ tab: "admins" })} label="Admins" value={counts.admins} sub="Workplace access" />
        <MetricTile href={employerTeamHref({ tab: "archived" })} label="Archived" value={counts.archived} sub="No longer active" />
      </MetricTileGrid>

      {!employees.length ? (
        <EmptyState title="No team members yet" description="When people join your workplace they will appear here." />
      ) : (
        <SurfaceSection title="Directory" description="Search, filter tabs, and move people between Users, Admins, and Archived.">
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading team…</p>}>
            <MyTeamTable employees={employees} counts={counts} />
          </Suspense>
        </SurfaceSection>
      )}
    </>
  );
}

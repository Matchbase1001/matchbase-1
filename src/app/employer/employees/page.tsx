import type { Metadata } from "next";
import { Suspense } from "react";
import { CalendarDays, CalendarX2, UserPlus, Users } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { MetricTile, MetricTileGrid, SurfaceSection } from "@/components/shell/app-page";
import { MyTeamTable } from "@/components/workforce/my-team-table";
import { EmployeeCsvImportButton } from "@/components/workforce/employee-csv-import";
import { employeeInTeamTab } from "@/lib/workforce/team-list";
import { isFormerEmployment } from "@/lib/workforce/employment-lifecycle";
import { employerTeamHref, weekMondayParam } from "@/lib/workforce/workplace-hrefs";
import { requireEmployer } from "@/server/auth/session";
import { redirect } from "next/navigation";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { photoSrcByEmployee } from "@/server/queries/employee-photos";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { loadManageWorkspace } from "@/server/queries/manage-workspace";
import { filterEmployeesForWorkspace } from "@/lib/workforce/manage-workspace";
import { WorkspaceInviteLinkButton } from "@/components/workforce/workspace-invite-link-button";
import { wf } from "@/server/services/workforce";

export const metadata: Metadata = { title: "My Team" };

export default async function EmployeesPage() {
  const ctx = await requireEmployer("employees:view");
  const manage = await loadManageWorkspace(ctx.org);
  if (manage.needsCreate) redirect("/employer/teams");
  const workforce = await loadOrgWorkforce(ctx.org.id);
  const employees = filterEmployeesForWorkspace(workforce.employees, manage.workplace?.id);
  const counts = {
    active: employees.filter((e) => employeeInTeamTab(e, "active")).length,
    onboarding: employees.filter((e) => employeeInTeamTab(e, "onboarding")).length,
    former: employees.filter((e) => employeeInTeamTab(e, "former")).length,
  };
  const openOnboardingByEmployee: Record<string, number> = {};
  const onboardingTasks = dataMode() === "demo" ? (wf(db()).onboardingTasks ?? []) : await getWorkforceRepo().listOnboardingTasks(ctx.org.id);
  for (const t of onboardingTasks) {
    if (t.orgId !== ctx.org.id) continue;
    if (t.status === "reviewed") continue;
    openOnboardingByEmployee[t.employeeId] = (openOnboardingByEmployee[t.employeeId] ?? 0) + 1;
  }
  const workplaces = manage.workplace ? [{ id: manage.workplace.id, label: manage.workplace.label }] : [];
  const canFlags = {
    manageAccess: ctx.can("employees:manage_access") || ctx.can("team:manage"),
    offboard: ctx.can("employees:offboard"),
    import: ctx.can("employees:edit") || ctx.can("import:run"),
    activate: ctx.can("employees:edit") || ctx.can("onboarding:review"),
  };

  const photoByEmployeeId = await photoSrcByEmployee(employees);
  const tz = ctx.org.settings?.timezone || "Australia/Sydney";
  const weekStart = weekMondayParam(new Date().toISOString(), tz);
  const joinedThisWeek = employees.filter((employee) => !isFormerEmployment(employee.status) && employee.createdAt.slice(0, 10) >= weekStart).length;

  return (
    <>
      <PageHeader
        eyebrow="Workplace"
        title="My Team"
        description={
          manage.workplace
            ? `${manage.workplace.label} — active, onboarding, and former employees in this workspace.`
            : "Active, onboarding, and former employees — manage your team or guide offboarding from here."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {manage.workplace ? <WorkspaceInviteLinkButton workplaceId={manage.workplace.id} /> : null}
            {canFlags.import ? <EmployeeCsvImportButton canImport /> : null}
          </div>
        }
      />

      {employees.length ? (
        <MetricTileGrid>
          <MetricTile
            href="/employer/employees"
            icon={Users}
            iconClassName="bg-primary-soft text-primary"
            label="Total team members"
            value={employees.length}
            sub={joinedThisWeek ? <span className="font-medium text-positive-fg">+{joinedThisWeek} this week</span> : undefined}
            className="overflow-hidden bg-[radial-gradient(120%_90%_at_100%_130%,color-mix(in_oklab,var(--primary)_26%,transparent),transparent_58%)]"
          />
          <MetricTile
            href="/employer/employees"
            icon={CalendarDays}
            iconClassName="bg-primary-soft text-primary"
            label="Active"
            value={counts.active}
            className="overflow-hidden bg-[radial-gradient(120%_90%_at_100%_130%,color-mix(in_oklab,var(--primary)_22%,transparent),transparent_58%)]"
          />
          <MetricTile
            href={employerTeamHref({ tab: "onboarding" })}
            icon={UserPlus}
            iconClassName="bg-positive-bg text-positive-fg"
            label="Onboarding"
            value={counts.onboarding}
            alert={counts.onboarding > 0}
            className="overflow-hidden bg-[radial-gradient(120%_90%_at_100%_130%,color-mix(in_oklab,var(--positive-fg)_22%,transparent),transparent_58%)]"
          />
          <MetricTile
            href={employerTeamHref({ tab: "former" })}
            icon={CalendarX2}
            iconClassName="bg-[#efe8ff] text-[#6d28d9] dark:bg-[#2a2148] dark:text-[#c4b5fd]"
            label="Former"
            value={counts.former}
            className="overflow-hidden bg-[radial-gradient(120%_90%_at_100%_130%,color-mix(in_oklab,#a78bfa_24%,transparent),transparent_58%)]"
          />
        </MetricTileGrid>
      ) : null}

      {!employees.length ? (
        <EmptyState
          title="No team members yet"
          description="Import a CSV or invite people when they join your workplace."
          action={canFlags.import ? <EmployeeCsvImportButton canImport /> : undefined}
        />
      ) : (
        <SurfaceSection title="Directory" description="View and manage all team members, their roles, locations and employment details.">
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading team…</p>}>
            <MyTeamTable
              employees={employees}
              counts={counts}
              workplaces={workplaces}
              openOnboardingByEmployee={openOnboardingByEmployee}
              canFlags={canFlags}
              photoByEmployeeId={photoByEmployeeId}
            />
          </Suspense>
        </SurfaceSection>
      )}
    </>
  );
}

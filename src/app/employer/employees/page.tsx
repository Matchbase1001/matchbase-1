import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { ExceptionStrip, SurfaceSection } from "@/components/shell/app-page";
import { MyTeamTable } from "@/components/workforce/my-team-table";
import { EmployeeCsvImportButton } from "@/components/workforce/employee-csv-import";
import { employeeInTeamTab } from "@/lib/workforce/team-list";
import { employerTeamHref } from "@/lib/workforce/workplace-hrefs";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { wf } from "@/server/services/workforce";

export const metadata: Metadata = { title: "My Team" };

export default async function EmployeesPage() {
  const ctx = await requireEmployer("employees:view");
  const workforce = await loadOrgWorkforce(ctx.org.id);
  const employees = workforce.employees;
  const counts = {
    active: employees.filter((e) => employeeInTeamTab(e, "active")).length,
    onboarding: employees.filter((e) => employeeInTeamTab(e, "onboarding")).length,
    former: employees.filter((e) => employeeInTeamTab(e, "former")).length,
  };
  const openOnboardingByEmployee: Record<string, number> = {};
  if (dataMode() === "demo") {
    for (const t of wf(db()).onboardingTasks ?? []) {
      if (t.orgId !== ctx.org.id) continue;
      if (t.status === "reviewed") continue;
      openOnboardingByEmployee[t.employeeId] = (openOnboardingByEmployee[t.employeeId] ?? 0) + 1;
    }
  }
  const workplaces = ctx.org.workplaces?.length
    ? ctx.org.workplaces.map((w) => ({ id: w.id, label: w.label }))
    : [{ id: "wp_main", label: ctx.org.headquarters || ctx.org.name }];
  const canFlags = {
    manageAccess: ctx.can("employees:manage_access") || ctx.can("team:manage"),
    offboard: ctx.can("employees:offboard"),
    import: ctx.can("employees:edit") || ctx.can("import:run"),
  };

  const invitationsByEmployeeId: Record<
    string,
    {
      id: string;
      status: "pending" | "accepted" | "declined" | "expired" | "withdrawn";
      roleTitle: string;
      deliveryStatus?: "queued" | "accepted_by_provider" | "failed" | "not_configured";
      deliveryError?: string;
      lastDeliveryAttemptAt?: string;
    }
  > = {};
  if (dataMode() === "demo") {
    const state = wf(db());
    const invCreatedAt = new Map<string, string>();
    for (const inv of state.employmentInvitations ?? []) {
      if (inv.orgId !== ctx.org.id || !inv.employmentId) continue;
      const prevAt = invCreatedAt.get(inv.employmentId);
      if (prevAt && prevAt >= inv.createdAt) continue;
      invCreatedAt.set(inv.employmentId, inv.createdAt);
      invitationsByEmployeeId[inv.employmentId] = {
        id: inv.id,
        status: inv.status,
        roleTitle: inv.roleTitle,
        deliveryStatus: inv.deliveryStatus,
        deliveryError: inv.deliveryError,
        lastDeliveryAttemptAt: inv.lastDeliveryAttemptAt,
      };
    }
    for (const e of employees) {
      if (invitationsByEmployeeId[e.id] || !e.sourceInvitationId) continue;
      const inv = (state.employmentInvitations ?? []).find((i) => i.id === e.sourceInvitationId);
      if (!inv) continue;
      invitationsByEmployeeId[e.id] = {
        id: inv.id,
        status: inv.status,
        roleTitle: inv.roleTitle,
        deliveryStatus: inv.deliveryStatus,
        deliveryError: inv.deliveryError,
        lastDeliveryAttemptAt: inv.lastDeliveryAttemptAt,
      };
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Workplace"
        title="My Team"
        description="Active, onboarding, and former employees — import, invite, or guide offboarding from here."
      />

      {counts.onboarding > 0 ? (
        <ExceptionStrip href={employerTeamHref({ tab: "onboarding" })} linkLabel="Review starters">
          <span className="font-medium">
            {counts.onboarding} starter{counts.onboarding === 1 ? "" : "s"} still onboarding
          </span>
          <span className="text-muted-foreground">
            {" "}
            · {counts.active} active
            {counts.former ? ` · ${counts.former} former` : ""}
          </span>
        </ExceptionStrip>
      ) : null}

      {!employees.length ? (
        <EmptyState
          title="No team members yet"
          description="Import a CSV or invite people when they join your workplace."
          action={canFlags.import ? <EmployeeCsvImportButton canImport /> : undefined}
        />
      ) : (
        <SurfaceSection title="Directory" description="Filter by Active, Onboarding, or Former employees. Use End employment for guided offboarding; bulk end remains a power action.">
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading team…</p>}>
            <MyTeamTable
              employees={employees}
              counts={counts}
              workplaces={workplaces}
              openOnboardingByEmployee={openOnboardingByEmployee}
              canFlags={canFlags}
              invitationsByEmployeeId={invitationsByEmployeeId}
            />
          </Suspense>
        </SurfaceSection>
      )}
    </>
  );
}

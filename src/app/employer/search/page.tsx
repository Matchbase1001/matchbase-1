import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/misc";
import { requireEmployer } from "@/server/auth/session";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { canReadWorkplaceRequests, searchWorkplaceRecords } from "@/lib/workforce/workplace-search";

export const metadata: Metadata = { title: "Search" };

export default async function EmployerSearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireEmployer();
  const q = (await searchParams).q ?? "";
  let workforce: Awaited<ReturnType<typeof loadOrgWorkforce>> | null = null;
  let failed = false;
  try {
    workforce = await loadOrgWorkforce(ctx.org.id);
  } catch {
    failed = true;
  }
  if (failed || !workforce) {
    return (
      <PageHeader
        title="Search"
        description="People, shifts, and requests could not be loaded. This is not the same as finding no matches."
      />
    );
  }
  const result = searchWorkplaceRecords({
    query: q,
    orgId: ctx.org.id,
    access: {
      canViewPeople: ctx.can("employees:view"),
      canViewRoster: ctx.can("roster:view"),
      canViewRequests: canReadWorkplaceRequests({
        rosterView: ctx.can("roster:view"),
        rosterEdit: ctx.can("roster:edit"),
        onboardingReview: ctx.can("onboarding:review"),
        payrollView: ctx.can("payroll:view"),
        timesheetsApprove: ctx.can("timesheets:approve"),
      }),
      locations: ctx.access.locations,
    },
    employees: workforce.employees,
    workplaces: ctx.org.workplaces ?? [],
    shifts: workforce.shiftDemands,
    swaps: workforce.shiftSwapRequests,
    extraHours: workforce.extraHoursRequests,
    corrections: workforce.attendanceCorrections,
  });
  const groups = [
    ["People", result.people],
    ["Shifts", result.shifts],
    ["Requests", result.requests],
  ] as const;
  const any = groups.some(([, rows]) => rows.length > 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Search" description="People, shifts, and requests you are allowed to open. Pay amounts are not included." />
      {!q.trim() ? <p className="text-sm text-muted-foreground">Type a name, role, location, or request.</p> : null}
      {q.trim() && !any ? <p className="text-sm">Nothing matched in the records you can open. Try a name, role, or location.</p> : null}
      {groups.map(([label, rows]) =>
        rows.length ? (
          <section key={label}>
            <h2 className="text-sm font-semibold">{label}</h2>
            <ul className="mt-1 space-y-1 text-sm">
              {rows.map((row) => (
                <li key={row.id}>
                  <Link className="text-primary hover:underline" href={row.href}>
                    {row.title}
                  </Link>
                  <span className="text-muted-foreground"> · {row.detail}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}
